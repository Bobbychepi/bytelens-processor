export {
  MediaProcessingService as ImageProcessor,
} from './media-processing.service.js';

export type {
  ProcessedMedia,
} from './media-processing.service.js';

export {
  MediaQualityService,
} from './media-quality.service.js';

export {
  MediaProcessingQueue,
} from './media-processing-queue.js';

export {
  MEDIA_QUALITY_PRESETS,
  getQualityPreset,
} from './media-quality-presets.js';

export type {
  MediaQualityPreset,
  QualityPreset,
} from './media-quality-presets.js';

export {
  MEDIA_POLICIES,
  getMediaPolicy,
} from './media-policy.js';

export type {
  MediaCategory,
  MediaPolicy,
} from './media-policy.js';

export {
  ImageProcessorError,
  InvalidImageError,
  ProcessorBusyError,
} from './errors.js';

export {
  resolveProcessOptions,
  resolveProcessorOptions,
} from './processor-options.js';

export type {
  PresetName,
  ProcessOptions,
  ProcessorOptions,
  ResolvedProcessOptions,
} from './processor-options.js';

export type {
  BatchResult,
  BatchItemResult,
} from './media-processing.service.js';
