import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, RefreshCw, Upload, Forward, Save, CheckCircle2 } from 'lucide-react';

const REVIEW_ROLES = ['SYSTEM_ADMIN', 'HEADTEACHER', 'BURSAR'];
const TERMS = ['TERM 1', 'TERM 2', 'TERM 3'];

function excelCellStyle(style) {
  if (!style || typeof style !== 'object') return undefined;
  const css = {};
  const font = style.font || {};
  const fill = style.fill?.fgColor || style.fill?.bgColor;
  const color = font.color?.rgb;
  const fillColor = fill?.rgb;
  if (color) css.color = `#${String(color).slice(-6)}`;
  if (fillColor) css.backgroundColor = `#${String(fillColor).slice(-6)}`;
  if (font.name) css.fontFamily = font.name;
  if (font.bold) css.fontWeight = '700';
  if (font.italic) css.fontStyle = 'italic';
  if (font.sz) css.fontSize = `${font.sz}px`;
  if (style.alignment?.horizontal) css.textAlign = style.alignment.horizontal;
  if (style.alignment?.vertical) css.verticalAlign = style.alignment.vertical;
  if (style.alignment?.wrapText) css.whiteSpace = 'pre-wrap';
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const border = style.border?.[side];
    if (border?.style) css[`border${side[0].toUpperCase()}${side.slice(1)}`] = `1px solid ${border.color?.rgb ? `#${String(border.color.rgb).slice(-6)}` : '#777'}`;
  }
  return css;
}

function compactStyle(style) {
  if (!style || typeof style !== 'object') return null;
  const color = style.font?.color?.rgb;
  const fill = style.fill?.fgColor || style.fill?.bgColor;
  const border = {};
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const value = style.border?.[side];
    if (value) border[side] = { style: value.style, color: value.color?.rgb ? { rgb: value.color.rgb } : undefined };
  }
  return {
    font: { bold: Boolean(style.font?.bold), italic: Boolean(style.font?.italic), name: style.font?.name, sz: style.font?.sz, color: color ? { rgb: color } : undefined },
    fill: fill?.rgb ? { fgColor: { rgb: fill.rgb } } : undefined,
    border,
    alignment: { horizontal: style.alignment?.horizontal, vertical: style.alignment?.vertical, wrapText: style.alignment?.wrapText }
  };
}

function headersFor(row = []) {
  const seen = new Map();
  return row.map((value, index) => {
    const base = String(value ?? '').trim() || `Column ${index + 1}`;
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function bytesToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

function normalizeValue(value) {
  return String(value ?? '').toLowerCase().trim();
}

export default function ExcelImportWorkbench({ request, user }) {
  const canEdit = user.role === 'BURSAR';
  const canForward = REVIEW_ROLES.includes(user.role);
  const [batches, setBatches] = useState([]);
  const [batch, setBatch] = useState(null);
  const [students, setStudents] = useState([]);
  const [recipients, setRecipients] = useState([]);
  const [preview, setPreview] = useState(null);
  const [kind, setKind] = useState('fees');
  const [academicYear, setAcademicYear] = useState(String(new Date().getFullYear()));
  const [term, setTerm] = useState(TERMS[0]);
  const [selectedSheetName, setSelectedSheetName] = useState('');
  const [activeSheetName, setActiveSheetName] = useState('');
  const [fileBusy, setFileBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sort, setSort] = useState({ column: '', direction: 1 });
  const [drafts, setDrafts] = useState({});
  const [studentOverrides, setStudentOverrides] = useState({});
  const [recipientId, setRecipientId] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [termFilter, setTermFilter] = useState('');

  async function loadBatches(year = yearFilter, selectedTerm = termFilter) {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (year) params.set('academicYear', year);
      if (selectedTerm) params.set('term', selectedTerm);
      const queryString = params.toString();
      const data = await request(`/imports${queryString ? `?${queryString}` : ''}`);
      setBatches(data.batches || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (canEdit) {
      request('/imports/students').then(data => setStudents(data.students || [])).catch(e => setError(e.message));
    }
    if (canForward) request('/imports/recipients').then(data => setRecipients(data.users || [])).catch(e => setError(e.message));
  }, []);
  useEffect(() => {
    if (yearFilter && !/^(19|20|21|22)\d{2}$/.test(yearFilter)) return;
    loadBatches(yearFilter, termFilter);
  }, [yearFilter, termFilter]);

  async function openBatch(id) {
    if (!id) {
      setBatch(null);
      return;
    }
    setError('');
    try {
      const data = await request(`/imports/${id}`);
      setBatch(data.batch);
      const sheetNames = (data.batch.sheets || []).map(sheet => sheet.name);
      setActiveSheetName(current => sheetNames.includes(current) ? current : sheetNames[0] || '');
      setDrafts({});
      setStudentOverrides({});
      setQuery('');
      setStatusFilter('');
    } catch (e) {
      setError(e.message);
    }
  }

  async function selectFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setMessage('');
    if (file.size > 3 * 1024 * 1024) {
      setError('Excel uploads must be 3 MB or smaller.');
      return;
    }
    setFileBusy(true);
    try {
      const extension = `.${file.name.split('.').pop().toLowerCase()}`;
      if (!['.xlsx', '.xls', '.csv'].includes(extension)) throw new Error('Choose an .xlsx, .xls, or .csv file.');
      const XLSX = await import('xlsx');
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: false, cellStyles: true });
      const sheets = workbook.SheetNames.map(name => {
        const worksheet = workbook.Sheets[name];
        const range = worksheet['!ref'] ? XLSX.utils.decode_range(worksheet['!ref']) : { e: { r: 0, c: 0 } };
        const rows = [];
        const displayRows = [];
        const styles = [];
        for (let r = 0; r <= range.e.r; r++) {
          const row = [];
          const displayRow = [];
          const styleRow = [];
          for (let c = 0; c <= range.e.c; c++) {
            const cell = worksheet[XLSX.utils.encode_cell({ r, c })];
            row.push(cell?.v ?? '');
            displayRow.push(cell?.w ?? String(cell?.v ?? ''));
            styleRow.push(compactStyle(cell?.s));
          }
          rows.push(row);
          displayRows.push(displayRow);
          styles.push(styleRow);
        }
        return {
          name,
          rows,
          displayRows,
          styles,
          columnWidths: (worksheet['!cols'] || []).map(column => ({ wch: column.wch, wpx: column.wpx, hidden: column.hidden })),
          rowHeights: (worksheet['!rows'] || []).map(row => ({ hpt: row.hpt, hidden: row.hidden })),
          merges: (worksheet['!merges'] || []).map(merge => ({ s: merge.s, e: merge.e }))
        };
      });
      const cellCount = sheets.reduce((total, sheet) => total + sheet.rows.reduce((count, row) => count + row.length, 0), 0);
      if (cellCount > 100_000) throw new Error('A workbook can contain up to 100,000 cells across its sheets.');
      setPreview({ fileName: file.name, fileType: extension, sourceFileBase64: bytesToBase64(buffer), sheets });
      setSelectedSheetName(sheets[0]?.name || '');
      setActiveSheetName(sheets[0]?.name || '');
    } catch (e) {
      setError(e.message || 'The selected workbook could not be read.');
    } finally {
      setFileBusy(false);
    }
  }

  async function saveImport() {
    if (!preview) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const data = await request('/imports', {
        method: 'POST',
        body: JSON.stringify({
          ...preview, kind, academicYear, term, selectedSheetName
        })
      });
      setMessage(`Saved ${data.batch.rowsCreated} rows from ${preview.fileName}. The original workbook and all sheets are retained.`);
      setPreview(null);
      await loadBatches();
      await openBatch(data.batch.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const sheets = batch?.sheets || preview?.sheets || [];
  const activeSheet = sheets.find(sheet => sheet.name === activeSheetName) || sheets[0];
  const headers = useMemo(() => {
    const savedHeaders = batch?.rows?.find(row => row.sheetName === activeSheet?.name)?.headers;
    return savedHeaders?.length ? savedHeaders : headersFor(activeSheet?.rows?.[0] || []);
  }, [batch, activeSheet]);
  const sheetRows = useMemo(() => {
    if (!batch || !activeSheet) return [];
    const rowsByIndex = new Map(batch.rows.filter(row => row.sheetName === activeSheet.name).map(row => [row.rowIndex, row]));
    const rows = (activeSheet.rows || []).slice(1).map((cells, index) => {
      const rowIndex = index + 1;
      return { cells, rowIndex, record: rowsByIndex.get(rowIndex) || null };
    });
    const filtered = rows.filter(item => {
      const record = item.record;
      if (statusFilter && (record?.matchStatus || 'EMPTY') !== statusFilter) return false;
      if (!query) return true;
      return (record ? JSON.stringify(record.values) : JSON.stringify(item.cells)).toLowerCase().includes(query.toLowerCase());
    });
    if (sort.column) {
      const columnIndex = headers.indexOf(sort.column);
      filtered.sort((a, b) => {
        const left = normalizeValue(a.record ? a.record.values[sort.column] : a.cells[columnIndex]);
        const right = normalizeValue(b.record ? b.record.values[sort.column] : b.cells[columnIndex]);
        return left.localeCompare(right, undefined, { numeric: true }) * sort.direction;
      });
    }
    return filtered;
  }, [batch, activeSheet, statusFilter, query, sort, headers]);

  function setCellDraft(record, header, value) {
    const current = drafts[record.id] || { ...(record.values || {}) };
    setDrafts({ ...drafts, [record.id]: { ...current, [header]: value } });
  }

  async function saveRow(record) {
    const values = drafts[record.id] || record.values;
    setError('');
    try {
      const body = { values };
      if (Object.prototype.hasOwnProperty.call(studentOverrides, record.id)) body.matchedStudentId = studentOverrides[record.id] || null;
      const data = await request(`/imports/${batch.id}/rows/${record.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      setBatch(current => ({ ...current, rows: current.rows.map(row => row.id === record.id ? data.row : row) }));
      setDrafts(current => { const next = { ...current }; delete next[record.id]; return next; });
      setStudentOverrides(current => { const next = { ...current }; delete next[record.id]; return next; });
      setMessage(`Row ${record.rowIndex + 1} saved with ${data.row.matchStatus.toLowerCase()} match status.`);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }

  async function mergeRow(record) {
    const hasDraft = Boolean(drafts[record.id] || Object.prototype.hasOwnProperty.call(studentOverrides, record.id));
    if (hasDraft) {
      if (!await saveRow(record)) return;
    }
    setError('');
    try {
      const data = await request(`/imports/${batch.id}/rows/${record.id}/merge`, { method: 'POST', body: '{}' });
      setBatch(current => ({ ...current, rows: current.rows.map(row => row.id === record.id ? data.row : row) }));
      setMessage(`${record.values?.['Full name'] || record.values?.['Student name'] || `Row ${record.rowIndex + 1}`} was archived for ${batch.academicYear} ${batch.term}.`);
    } catch (e) {
      setError(e.message);
    }
  }

  async function forwardBatch() {
    if (!recipientId || !batch) return;
    setError('');
    try {
      const data = await request(`/imports/${batch.id}/forward`, { method: 'POST', body: JSON.stringify({ recipientId }) });
      setMessage(`Forwarded to ${data.recipients.map(recipient => `${recipient.name} (${recipient.role})`).join(', ')}.`);
      await openBatch(batch.id);
    } catch (e) {
      setError(e.message);
    }
  }

  async function downloadOriginal() {
    try {
      const blob = await request(`/imports/${batch.id}/original`, { responseType: 'blob' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = batch.fileName;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message);
    }
  }

  async function exportSheet(format) {
    if (!activeSheet) return;
    const XLSX = await import('xlsx');
    const rowsByIndex = new Map((batch?.rows || []).filter(row => row.sheetName === activeSheet.name).map(row => [row.rowIndex, row]));
    const aoa = (activeSheet.rows || []).map((cells, rowIndex) => {
      if (!rowIndex) return cells;
      const record = rowsByIndex.get(rowIndex);
      if (!record) return cells;
      const values = drafts[record.id] || record.values;
      return headers.map((header, index) => Object.prototype.hasOwnProperty.call(values, header) ? values[header] : cells[index] ?? '');
    });
    if (format === 'csv') {
      const content = XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(aoa));
      const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${activeSheet.name}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
      return;
    }
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(aoa), activeSheet.name.slice(0, 31) || 'Sheet1');
    XLSX.writeFile(workbook, `${activeSheet.name}.xlsx`);
  }

  async function refresh() {
    await loadBatches();
    if (batch) await openBatch(batch.id);
  }

  return <section className="import-workbench">
    <div className="page-head">
      <div><div className="eyebrow">YEAR-TAGGED FINANCIAL RECORDS</div><h1><FileSpreadsheet size={24}/> Excel Import & Review</h1><p>Original workbooks are preserved; matched and unmerged rows stay reviewable by year and term.</p></div>
      <button className="secondary-btn" onClick={refresh}><RefreshCw size={15}/> Refresh</button>
    </div>
    {error && <div className="alert" role="alert">{error}</div>}
    {message && <div className="success-banner"><CheckCircle2 size={16}/>{message}</div>}

    {canEdit && <section className="import-card">
      <h2>Upload a workbook</h2>
      <p>Excel and CSV files up to 3 MB. A read-only original preview appears before saving.</p>
      <div className="import-controls">
        <label>Record type<select value={kind} onChange={event => setKind(event.target.value)}><option value="students">Student records</option><option value="fees">Fees</option><option value="balances">Balances</option></select></label>
        <label>Academic year<input value={academicYear} inputMode="numeric" maxLength={4} onChange={event => setAcademicYear(event.target.value)}/></label>
        <label>Term<input value={term} maxLength={40} onChange={event => setTerm(event.target.value)}/></label>
        <label className="secondary-btn import-file-label"><Upload size={15}/>{fileBusy ? 'Reading…' : 'Choose Excel / CSV'}<input type="file" accept=".xlsx,.xls,.csv" onChange={selectFile}/></label>
      </div>
      {preview && <>
        <div className="import-controls import-preview-meta">
          <b>{preview.fileName}</b>
          <label>Sheet for automatic matching<select value={selectedSheetName} onChange={event => setSelectedSheetName(event.target.value)}>{preview.sheets.map(sheet => <option key={sheet.name}>{sheet.name}</option>)}</select></label>
          <label>Preview sheet<select value={activeSheetName} onChange={event => setActiveSheetName(event.target.value)}>{preview.sheets.map(sheet => <option key={sheet.name}>{sheet.name}</option>)}</select></label>
          <button className="primary-btn" disabled={saving || !academicYear.match(/^(19|20|21|22)\d{2}$/) || !term.trim()} onClick={saveImport}>{saving ? 'Saving…' : 'Save import batch'}</button>
        </div>
        <OriginalPreview sheet={activeSheet}/>
      </>}
    </section>}

    <section className="import-card">
      <div className="import-batch-heading"><h2>Saved imports</h2><div className="import-year-filters"><label>Academic year<input value={yearFilter} maxLength={4} inputMode="numeric" placeholder="All years" onChange={event => setYearFilter(event.target.value)}/></label><label>Term<select value={termFilter} onChange={event => setTermFilter(event.target.value)}><option value="">All terms</option>{TERMS.map(value => <option key={value}>{value}</option>)}</select></label></div><label>Choose batch<select value={batch?.id || ''} onChange={event => openBatch(event.target.value)}><option value="">Select an import batch</option>{batches.map(item => <option key={item.id} value={item.id}>{item.academicYear} · {item.term} · {item.fileName} · {item._count?.rows || 0} rows</option>)}</select></label></div>
      {loading && <div className="empty">Loading import batches…</div>}
      {!loading && !batches.length && <div className="empty">No Excel import batches yet.</div>}
      {batch && <>
        <div className="import-batch-meta"><b>{batch.fileName}</b><span>{batch.kind} · {batch.academicYear} · {batch.term}</span><span>Uploaded by {batch.createdBy?.name || 'staff'} on {new Date(batch.createdAt).toLocaleString()}</span>{!canEdit&&<span className="import-read-only">Read-only administrator view</span>}<button className="secondary-btn" onClick={downloadOriginal}><Download size={14}/> Original workbook</button></div>
        <div className="import-tools">
          <label>Sheet<select value={activeSheetName} onChange={event => setActiveSheetName(event.target.value)}>{batch.sheets.map(sheet => <option key={sheet.name}>{sheet.name}</option>)}</select></label>
          <label>Find rows<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search imported values"/></label>
          <label>Match status<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="">All statuses</option>{['MATCHED','REVIEW','AMBIGUOUS','UNMATCHED','MERGED'].map(status => <option key={status}>{status}</option>)}</select></label>
          <button className="secondary-btn" onClick={() => exportSheet('xlsx')}><Download size={14}/> Export XLSX</button>
          <button className="secondary-btn" onClick={() => exportSheet('csv')}><Download size={14}/> Export CSV</button>
        </div>
        {canForward && <div className="import-forward"><label>Forward for review<select value={recipientId} onChange={event => setRecipientId(event.target.value)}><option value="">Choose authorized reviewer</option>{recipients.filter(recipient => recipient.id !== user.id).map(recipient => <option key={recipient.id} value={recipient.id}>{recipient.name} · {recipient.role}</option>)}</select></label><button className="secondary-btn" disabled={!recipientId} onClick={forwardBatch}><Forward size={14}/> Forward</button></div>}
        <div className="import-forward-history">{(batch.forwards || []).map(forward => <span key={forward.id}>{forward.sender?.name} → {forward.recipient?.name} · {new Date(forward.sentAt).toLocaleString()} · {forward.status}</span>)}</div>
        <OnlineGrid
          batch={batch}
          sheet={activeSheet}
          headers={headers}
          rows={sheetRows}
          canEdit={canEdit}
          students={students}
          drafts={drafts}
          overrides={studentOverrides}
          onCellChange={setCellDraft}
          onStudentChange={(row, id) => setStudentOverrides(current => ({ ...current, [row.id]: id }))}
          onSave={saveRow}
          onMerge={mergeRow}
          onSort={column => setSort(current => ({ column, direction: current.column === column ? -current.direction : 1 }))}
        />
      </>}
    </section>
  </section>;
}

function OriginalPreview({ sheet }) {
  if (!sheet) return null;
  const rows = sheet.rows || [];
  const mergeStarts = new Map();
  const mergedCells = new Set();
  for (const merge of sheet.merges || []) {
    const { s, e } = merge;
    mergeStarts.set(`${s.r}:${s.c}`, { rowSpan: e.r - s.r + 1, colSpan: e.c - s.c + 1 });
    for (let r = s.r; r <= e.r; r++) for (let c = s.c; c <= e.c; c++) {
      if (r !== s.r || c !== s.c) mergedCells.add(`${r}:${c}`);
    }
  }
  return <div className="original-preview">
    <div className="original-preview-label">Original sheet: {sheet.name} · {rows.length} rows</div>
    <div className="original-preview-scroll"><table><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex} style={sheet.rowHeights?.[rowIndex]?.hpt ? { height: `${sheet.rowHeights[rowIndex].hpt * 1.33}px` } : undefined}><th>{rowIndex + 1}</th>{row.map((value, columnIndex) => {
      const key = `${rowIndex}:${columnIndex}`;
      if (mergedCells.has(key)) return null;
      const merge = mergeStarts.get(key);
      const width = sheet.columnWidths?.[columnIndex]?.wch;
      const style = excelCellStyle(sheet.styles?.[rowIndex]?.[columnIndex]) || {};
      if (width) style.width = `${width * 7}px`;
      return <td key={columnIndex} rowSpan={merge?.rowSpan} colSpan={merge?.colSpan} style={style}>{String(sheet.displayRows?.[rowIndex]?.[columnIndex] ?? value ?? '')}</td>;
    })}</tr>)}</tbody></table></div>
  </div>;
}

function OnlineGrid({ batch, sheet, headers, rows, canEdit, students, drafts, overrides, onCellChange, onStudentChange, onSave, onMerge, onSort }) {
  if (!sheet) return <div className="empty">This workbook has no readable sheets.</div>;
  return <div className="import-grid-scroll"><table className="import-grid">
    <thead><tr><th>Row</th>{headers.map(header => <th key={header}><button onClick={() => onSort(header)}>{header}</button></th>)}<th>Match</th><th>Student candidate</th>{canEdit && <th>Actions</th>}</tr></thead>
    <tbody>{rows.map(({ cells, rowIndex, record }) => {
      const values = record ? drafts[record.id] || record.values : null;
      const selectedStudentId = Object.prototype.hasOwnProperty.call(overrides, record?.id) ? overrides[record.id] : record?.matchedStudentId || '';
      return <tr key={record?.id || `${sheet.name}-${rowIndex}`}>
        <th>{rowIndex + 1}</th>
        {headers.map((header, index) => <td key={`${header}-${index}`}>
          {canEdit && record && !record.mergedAt
            ? <input aria-label={`${header}, row ${rowIndex + 1}`} value={values?.[header] ?? ''} onChange={event => onCellChange(record, header, event.target.value)}/>
            : String(values?.[header] ?? cells[index] ?? '')}
        </td>)}
        <td><span className={`import-status import-status-${(record?.matchStatus || 'UNMATCHED').toLowerCase()}`}>{record?.matchStatus || 'UNMERGED'}</span>{record?.matchCandidates?.length > 1 && <small>{record.matchCandidates.length} candidates</small>}</td>
        <td>{canEdit && record && !record.mergedAt
          ? <select aria-label={`Match student, row ${rowIndex + 1}`} value={selectedStudentId} onChange={event => onStudentChange(record, event.target.value)}><option value="">Confirm student…</option>{students.map(student => <option key={student.id} value={student.id}>{student.name}{student.admissionNumber ? ` · ${student.admissionNumber}` : ''}</option>)}</select>
          : record?.matchCandidates?.map(candidate => candidate.name).join(', ') || (record?.matchedStudentId ? students.find(student => student.id === record.matchedStudentId)?.name : '') || '—'}</td>
        {canEdit && <td className="import-row-actions">{record && !record.mergedAt && <>
          <button className="secondary-btn" onClick={() => onSave(record)}><Save size={13}/> Save</button>
          <button className="primary-btn" disabled={!selectedStudentId} onClick={() => onMerge(record)}>Merge</button>
        </>}{record?.mergedAt && <span>Archived {new Date(record.mergedAt).toLocaleDateString()}</span>}</td>}
      </tr>;
    })}{!rows.length && <tr><td colSpan={headers.length + (canEdit ? 4 : 3)}>No rows match the current filters.</td></tr>}</tbody>
  </table></div>;
}
