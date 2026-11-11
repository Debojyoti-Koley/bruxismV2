import { NativeModule, requireNativeModule } from 'expo';

import type {
  BruxAnalyzerModuleEvents,
  JobResult,
  ProgressEvent,
} from './BruxAnalyzer.types';

declare class BruxAnalyzerModule extends NativeModule<BruxAnalyzerModuleEvents> {
  startJob(uri: string, fileName: string): Promise<string>;
  getStatus(): ProgressEvent | null;
  getPendingResults(): Promise<JobResult[]>;
  acknowledgeResult(jobId: string): Promise<void>;
}

export default requireNativeModule<BruxAnalyzerModule>('BruxAnalyzer');
