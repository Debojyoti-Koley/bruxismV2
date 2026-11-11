export type Stage = 'idle' | 'uploading' | 'analyzing' | 'done' | 'error';

export type ProgressEvent = {
  jobId: string;
  stage: Stage;
  progress: number; // 0..1, or -1 when unknown (show indeterminate bar)
  fileName: string;
};

export type JobResult = {
  jobId: string;
  fileName: string;
  status: 'done' | 'error';
  error?: string; // human-readable, set when status === 'error'
  count: number; // confirmed grinding bursts (the number shown and saved)
  episodes: number; // confirmed episodes
  possible: number; // possible events (not counted)
  durationSec: number; // recording length
  analyzedAt: string; // ISO 8601, device local time
};

export type BruxAnalyzerModuleEvents = {
  onProgress: (e: ProgressEvent) => void;
  onComplete: (r: JobResult) => void;
};
