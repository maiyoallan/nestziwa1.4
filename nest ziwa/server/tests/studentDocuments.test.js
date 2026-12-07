import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeDocumentFileName, validateStudentDocumentUpload } from '../src/utils/studentDocuments.js';

const pdf = Buffer.from('%PDF-1.7\nSchool record\n%%EOF');
const pdfInput = (overrides = {}) => ({ fileName: 'record.pdf', mimeType: 'application/pdf', base64: pdf.toString('base64'), ...overrides });

test('document uploads require a permitted extension, matching MIME, valid signature, and bounded bytes', () => {
  const valid = validateStudentDocumentUpload(pdfInput());
  assert.equal(valid.error, undefined);
  assert.equal(valid.sizeBytes, pdf.length);
  assert.equal(valid.sha256.length, 64);
  assert.match(validateStudentDocumentUpload(pdfInput({ fileName: 'record.exe' })).error, /PDF, DOCX/);
  assert.match(validateStudentDocumentUpload(pdfInput({ mimeType: 'text/plain' })).error, /does not match/);
  assert.match(validateStudentDocumentUpload(pdfInput({ base64: Buffer.from('not a pdf').toString('base64') })).error, /contents do not match/);
  assert.match(validateStudentDocumentUpload(pdfInput({ base64: 'not base64!' })).error, /malformed/);
});

test('document filenames discard paths and control characters', () => {
  assert.equal(sanitizeDocumentFileName('C:\\private\\student.pdf\n'), 'student.pdf');
});
