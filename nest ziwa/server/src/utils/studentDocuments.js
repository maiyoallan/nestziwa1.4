import { createHash } from 'node:crypto';

export const MAX_STUDENT_DOCUMENT_BYTES = 3 * 1024 * 1024;
export const STUDENT_DOCUMENT_CATEGORIES = ['ADMISSION','IDENTITY','MEDICAL','ACADEMIC','TRANSFER','CONSENT','OTHER'];

const FORMATS = new Map([
  ['.pdf', { mimeType: 'application/pdf', signature: bytes => bytes.subarray(0, 5).toString('ascii') === '%PDF-' }],
  ['.docx', { mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', signature: bytes => bytes.subarray(0, 4).equals(Buffer.from([0x50,0x4b,0x03,0x04])) }],
  ['.xlsx', { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', signature: bytes => bytes.subarray(0, 4).equals(Buffer.from([0x50,0x4b,0x03,0x04])) }],
  ['.jpg', { mimeType: 'image/jpeg', signature: bytes => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff }],
  ['.jpeg', { mimeType: 'image/jpeg', signature: bytes => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff }],
  ['.png', { mimeType: 'image/png', signature: bytes => bytes.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])) }]
]);

export function sanitizeDocumentFileName(value) {
  const leaf = String(value || '').split(/[\\/]/).pop() || '';
  return leaf.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 150);
}

export function validateStudentDocumentUpload({ fileName, mimeType, base64 }) {
  const safeName = sanitizeDocumentFileName(fileName);
  const ext = safeName.slice(safeName.lastIndexOf('.')).toLowerCase();
  const format = FORMATS.get(ext);
  if (!safeName || !format) return { error: 'Upload a PDF, DOCX, XLSX, JPEG, or PNG document.' };
  if (String(mimeType || '').toLowerCase() !== format.mimeType) return { error: 'The file type does not match its extension.' };
  const encoded = String(base64 || '');
  if (!encoded || encoded.length > Math.ceil(MAX_STUDENT_DOCUMENT_BYTES / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    return { error: 'The document is empty, malformed, or larger than 3 MB.' };
  }
  const bytes = Buffer.from(encoded, 'base64');
  if (!bytes.length || bytes.length > MAX_STUDENT_DOCUMENT_BYTES || bytes.toString('base64') !== encoded) return { error: 'The document is empty, malformed, or larger than 3 MB.' };
  if (!format.signature(bytes)) return { error: 'The file contents do not match the declared document type.' };
  return { fileName: safeName, mimeType: format.mimeType, bytes, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}
