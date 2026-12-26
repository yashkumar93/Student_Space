import { callSessionRpc } from './supabase';

export async function assignmentRpc(name, token, data) {
  const result = await callSessionRpc(name, { p_data: data }, token);
  if (result.error) throw result.error;
  return result.data;
}

export function validateFileTotal(files) {
  if (files.reduce((sum, file) => sum + (file?.size || 0), 0) > 10 * 1024 * 1024) {
    throw new Error('PDFs must total 10 MB or less.');
  }
}

export async function encodePdf(file) {
  if (!file || file.size > 5 * 1024 * 1024 || await file.slice(0, 5).text() !== '%PDF-') {
    throw new Error('Choose a valid PDF of up to 5 MB.');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the PDF. Choose the file again.'));
    reader.onload = () => resolve({ kind: 'pdf', name: file.name, content: reader.result.split(',')[1] });
    reader.readAsDataURL(file);
  });
}

export function validLink(raw) {
  try {
    return ['http:', 'https:'].includes(new URL(raw).protocol) && /^https?:\/\//i.test(raw);
  } catch {
    return false;
  }
}
