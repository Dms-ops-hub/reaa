import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  MAX_UPLOAD_FILES,
  MAX_FILE_SIZE_BYTES,
  MAX_TOTAL_UPLOAD_BYTES,
  MAX_FILE_SIZE_MB,
  MAX_TOTAL_UPLOAD_MB,
  isPdfBuffer,
} from '@/lib/upload-limits';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    let files = formData.getAll('files') as File[];
    if (files.length === 0) {
      files = formData.getAll('file') as File[];
    }

    if (files.length === 0) {
      return NextResponse.json(
        { error: 'No file provided in request.' },
        { status: 400 }
      );
    }

    if (files.length > MAX_UPLOAD_FILES) {
      return NextResponse.json(
        { error: `Maximum ${MAX_UPLOAD_FILES} PDFs allowed.` },
        { status: 400 }
      );
    }

    let totalBytes = 0;
    for (const file of files) {
      const isPdfExt = file.name.toLowerCase().endsWith('.pdf');
      const isPdfMime = file.type === 'application/pdf';
      if (!isPdfExt && !isPdfMime) {
        return NextResponse.json(
          { error: `Only PDF files are supported. "${file.name}" is not a valid PDF document.` },
          { status: 400 }
        );
      }

      if (file.size > MAX_FILE_SIZE_BYTES) {
        return NextResponse.json(
          { error: `"${file.name}" exceeds maximum allowed file size of ${MAX_FILE_SIZE_MB} MB.` },
          { status: 413 }
        );
      }

      totalBytes += file.size;
    }

    if (totalBytes > MAX_TOTAL_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: `Combined upload size exceeds maximum allowed limit of ${MAX_TOTAL_UPLOAD_MB} MB.` },
        { status: 413 }
      );
    }

    const file = files[0];
    let fileName = formData.get('fileName') as string | null;

    if (!fileName) {
      const cleanBaseName = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
      fileName = `${Date.now()}_${cleanBaseName}.pdf`;
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    if (!isPdfBuffer(buffer)) {
      return NextResponse.json(
        { error: `Invalid PDF header. "${file.name}" is not a valid PDF file.` },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json(
        { error: 'Supabase storage credentials not configured on server.' },
        { status: 500 }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false },
    });

    const { data: uploadData, error: uploadError } = await supabase.storage
      .from('temp_documents')
      .upload(fileName, buffer, {
        contentType: 'application/pdf',
        upsert: true,
      });

    if (uploadError) {
      console.error('Server upload error to temp_documents:', uploadError);
      return NextResponse.json(
        { error: uploadError.message },
        { status: 500 }
      );
    }

    const targetPath = uploadData?.path || fileName;
    const { data: urlData } = supabase.storage
      .from('temp_documents')
      .getPublicUrl(targetPath);

    let fileUrl = urlData?.publicUrl || '';

    if (!fileUrl) {
      const { data: signedData } = await supabase.storage
        .from('temp_documents')
        .createSignedUrl(targetPath, 3600);
      fileUrl = signedData?.signedUrl || '';
    }

    return NextResponse.json({
      success: true,
      fileUrl,
      fileName,
      path: targetPath,
    });
  } catch (error: any) {
    console.error('Fatal error in /api/upload route:', error);
    return NextResponse.json(
      { error: error.message || 'Internal server error during upload.' },
      { status: 500 }
    );
  }
}
