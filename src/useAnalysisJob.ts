import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, ToastAndroid } from 'react-native';

import BruxAnalyzer, {
  type JobResult,
  type ProgressEvent,
} from '../modules/brux-analyzer';
import { getSetting, saveResult, setSetting } from './db';

export function useAnalysisJob() {
  const [progress, setProgress] = useState<ProgressEvent | null>(null);
  const [savedVersion, setSavedVersion] = useState(0);
  const [autosave, setAutosaveState] = useState(false);
  const queue = useRef<JobResult[]>([]);
  const seen = useRef<Set<string>>(new Set());
  const showing = useRef(false);

  const showNext = useCallback(function showNext(): void {
    if (showing.current) return;
    const result = queue.current.shift();
    if (!result) return;
    showing.current = true;

    const next = () => {
      showing.current = false;
      showNext();
    };

    const acknowledge = () => {
      BruxAnalyzer.acknowledgeResult(result.jobId)
        .catch((e: unknown) =>
          console.warn('[BruxAnalyzer] acknowledgeResult failed', e)
        )
        .finally(next);
    };

    if (result.status === 'error') {
      Alert.alert(
        'Analysis failed',
        result.error ?? 'Unknown error.',
        [{ text: 'OK', onPress: acknowledge }],
        { cancelable: false }
      );
      return;
    }

    const save = async () => {
      try {
        await saveResult(result);
      } catch (e) {
        console.warn('[db] save failed', e);
        // Not acknowledged: the result stays pending and is offered again on the next sync.
        seen.current.delete(result.jobId);
        Alert.alert('Could not save', 'The result was not saved. It will be offered again.', [
          { text: 'OK', onPress: next },
        ]);
        return;
      }
      setSavedVersion((v) => v + 1);
      acknowledge();
    };

    const showSaveAlert = () => {
      Alert.alert(
        'Analysis complete',
        `${result.count} grinding events found\n${result.episodes} episodes, ${result.possible} possible\nFile: ${result.fileName}`,
        [
          { text: 'Dismiss', style: 'cancel', onPress: acknowledge },
          { text: 'Save', onPress: () => void save() },
        ],
        { cancelable: false }
      );
    };

    void (async () => {
      // Read the stored value at the moment the result is handled (live or pending).
      let auto = false;
      try {
        auto = (await getSetting('autosave')) === '1';
      } catch (e) {
        console.warn('[settings] read autosave failed', e);
      }
      if (!auto) {
        showSaveAlert();
        return;
      }
      try {
        await saveResult(result);
      } catch (e) {
        console.warn('[db] autosave failed', e);
        showSaveAlert();
        return;
      }
      ToastAndroid.show(`Saved: ${result.count} grinding events`, ToastAndroid.SHORT);
      setSavedVersion((v) => v + 1);
      acknowledge();
    })();
  }, []);

  const enqueue = useCallback(
    (result: JobResult) => {
      if (seen.current.has(result.jobId)) return;
      seen.current.add(result.jobId);
      queue.current.push(result);
      showNext();
    },
    [showNext]
  );

  const sync = useCallback(async () => {
    try {
      setProgress(BruxAnalyzer.getStatus());
      const pending = await BruxAnalyzer.getPendingResults();
      pending.forEach(enqueue);
    } catch (e) {
      console.warn('[BruxAnalyzer] sync failed', e);
    }
  }, [enqueue]);

  useEffect(() => {
    const progressSub = BruxAnalyzer.addListener('onProgress', (e) =>
      setProgress(e)
    );
    const completeSub = BruxAnalyzer.addListener('onComplete', (r) => {
      setProgress(null);
      // In the background the alert comes from getPendingResults on the next "active".
      if (AppState.currentState === 'active') enqueue(r);
    });
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync();
    });
    void sync();
    return () => {
      progressSub.remove();
      completeSub.remove();
      appSub.remove();
    };
  }, [enqueue, sync]);

  useEffect(() => {
    let cancelled = false;
    getSetting('autosave')
      .then((v) => {
        if (!cancelled) setAutosaveState(v === '1');
      })
      .catch((e: unknown) => console.warn('[settings] load autosave failed', e));
    return () => {
      cancelled = true;
    };
  }, []);

  const setAutosave = useCallback(async (value: boolean) => {
    setAutosaveState(value);
    try {
      await setSetting('autosave', value ? '1' : '0');
    } catch (e) {
      console.warn('[settings] save autosave failed', e);
      setAutosaveState(!value);
      Alert.alert('Could not change the setting', 'Try again.');
    }
  }, []);

  const start = useCallback(async (uri: string, fileName: string) => {
    setProgress({ jobId: '', stage: 'uploading', progress: 0, fileName });
    try {
      await BruxAnalyzer.startJob(uri, fileName);
    } catch (e) {
      setProgress(BruxAnalyzer.getStatus());
      Alert.alert(
        'Could not start',
        e instanceof Error ? e.message : 'Unknown error.'
      );
    }
  }, []);

  return {
    progress,
    busy: progress !== null,
    start,
    savedVersion,
    autosave,
    setAutosave,
  };
}