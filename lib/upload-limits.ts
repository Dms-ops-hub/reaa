export const MAX_UPLOAD_FILES = 2;
export const MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024;
export const MAX_TOTAL_UPLOAD_BYTES = 3 * 1024 * 1024;
export const MAX_FILE_SIZE_MB = 2;
export const MAX_TOTAL_UPLOAD_MB = 3;
export const ALLOWED_MIME_TYPES = ['application/pdf'] as const;

export function isPdfBuffer(buffer: Buffer | Uint8Array): boolean {
  if (!buffer || buffer.length < 5) return false;
  return (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  );
}

export function validatePdfSelection(
  files: Array<{ name: string; size: number; type?: string }>
): { valid: boolean; error?: string } {
  if (files.length > MAX_UPLOAD_FILES) {
    return {
      valid: false,
      error: `Maximum ${MAX_UPLOAD_FILES} PDFs allowed. You selected ${files.length} files.`,
    };
  }

  let totalBytes = 0;
  for (const file of files) {
    const isPdfExt = file.name.toLowerCase().endsWith('.pdf');
    const isPdfMime = file.type === 'application/pdf';

    if (!isPdfExt && !isPdfMime) {
      return {
        valid: false,
        error: `Only PDF files are supported. "${file.name}" is not a valid PDF document.`,
      };
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return {
        valid: false,
        error: `"${file.name}" exceeds the maximum limit of ${MAX_FILE_SIZE_MB} MB per file.`,
      };
    }

    totalBytes += file.size;
  }

  if (totalBytes > MAX_TOTAL_UPLOAD_BYTES) {
    return {
      valid: false,
      error: `Combined file size exceeds ${MAX_TOTAL_UPLOAD_MB} MB (${(totalBytes / (1024 * 1024)).toFixed(2)} MB total).`,
    };
  }

  return { valid: true };
}
