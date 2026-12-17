'use client';

import { useState, useCallback, useRef } from 'react';
import { uploadVideoToLibrary, MAX_UPLOAD_BYTES } from '@/lib/video-library';
import { useToast } from '@/hooks/use-toast';

export type UploadStatus = 'idle' | 'uploading' | 'ready' | 'failed';

export interface UploadedVideo {
  id: string;
  storagePath: string;
  storageBucket?: string;
  publicUrl: string;
  filename: string;
  filesize: number;
  mimeType: string;
  status: UploadStatus;
  errorMessage?: string;
}

interface UseVideoUploadOptions {
  onSuccess?: (video: UploadedVideo) => void;
}

// Batas jujur: publish memuat file di Edge Function; library chunked maks 500 MB.
const MAX_FILE_SIZE = MAX_UPLOAD_BYTES;
const ALLOWED_MIME = ['video/mp4'];

export function useVideoUpload(options?: UseVideoUploadOptions) {
  const { toast } = useToast();
  const [status, setStatus] = useState<UploadStatus>('idle');
  const [progress, setProgress] = useState(0);
  const [uploadedVideo, setUploadedVideo] = useState<UploadedVideo | null>(null);
  const [currentFile, setCurrentFile] = useState<File | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isUploadingRef = useRef(false);

  const upload = useCallback(async (file: File): Promise<UploadedVideo | null> => {
    if (isUploadingRef.current) {
      console.warn('[VIDEO UPLOAD] Upload already in progress, ignoring duplicate call');
      return null;
    }

    // Validate mime type
    if (!ALLOWED_MIME.includes(file.type)) {
      toast({
        title: 'Unsupported file type',
        description: 'Only MP4 video files are allowed.',
        variant: 'destructive',
      });
      return null;
    }

    // Validate file size
    if (file.size > MAX_FILE_SIZE) {
      toast({
        title: 'File too large',
        description: 'Maximum file size is 500 MB.',
        variant: 'destructive',
      });
      return null;
    }

    isUploadingRef.current = true;
    abortControllerRef.current = new AbortController();
    setCurrentFile(file);
    setStatus('uploading');
    setProgress(0);

    try {
      // Upload lewat library bersama: file >40 MB otomatis terpotong per
      // 40 MB (batas global Supabase 50 MiB/file) dan tercatat di
      // video_imports, jadi video yang sama langsung tersedia di
      // Clipper/Analyzer/Hook/Scene/Subtitles. youtube-publish menggabungkan
      // kembali potongan ".parts" sebelum upload ke YouTube.
      const row = await uploadVideoToLibrary(file, setProgress);
      if (!row.storage_path) throw new Error('Upload selesai tanpa storage path.');
      const video: UploadedVideo = {
        id: row.id,
        storagePath: row.storage_path,
        storageBucket: 'videos',
        publicUrl: '',
        filename: file.name,
        filesize: file.size,
        mimeType: file.type,
        status: 'ready',
      };
      setUploadedVideo(video);
      setStatus('ready');
      setProgress(100);
      options?.onSuccess?.(video);
      toast({ title: 'Upload complete', description: `${file.name} is ready to publish.` });
      return video;
    } catch (err) {
      if (err instanceof Error && err.message === 'Upload cancelled') {
        setStatus('idle');
        setProgress(0);
        toast({ title: 'Upload cancelled' });
        return null;
      }

      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[VIDEO UPLOAD] Upload failed:', message);
      setStatus('failed');
      setUploadedVideo(null);
      toast({ title: 'Upload failed', description: message, variant: 'destructive' });
      return null;
    } finally {
      isUploadingRef.current = false;
      abortControllerRef.current = null;
    }
  }, [toast, options]);

  const cancel = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  }, []);

  const retry = useCallback(async (file?: File): Promise<UploadedVideo | null> => {
    const fileToRetry = file || currentFile;
    if (!fileToRetry) {
      toast({ title: 'No file to retry', variant: 'destructive' });
      return null;
    }
    return upload(fileToRetry);
  }, [upload, currentFile, toast]);

  const reset = useCallback(() => {
    setStatus('idle');
    setProgress(0);
    setUploadedVideo(null);
    setCurrentFile(null);
  }, []);

  return {
    status,
    progress,
    uploadedVideo,
    currentFile,
    upload,
    cancel,
    retry,
    reset,
  };
}
