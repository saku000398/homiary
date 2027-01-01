const nativeOnly = async (): Promise<never> => {
  throw new Error('画像やPDFの OCR には iOS または Android の開発ビルドが必要です。');
};

export {
  nativeOnly as expandBatchInputsToRecords,
  nativeOnly as processSingleOcrRecord,
  nativeOnly as runBoundedOcrQueue,
};
