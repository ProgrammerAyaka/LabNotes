/**
 * Unified AI client barrel — re-exports modular services under `src/services/ai/`.
 */
export { canUseRealAI, testAIConnection } from './ai/httpClient';
export type { VisionImageInput } from './ai/httpClient';
export {
  fetchHostedAIConfig,
  getCachedHostedAIConfig,
  isHostedProxySupported,
  resolveEffectiveAIMode,
} from './ai/hostedConfig';
export type { HostedAIConfig } from './ai/hostedConfig';

export {
  createExperimentFromSop,
  extractSopContextFromImage,
  extractSopContextFromImages,
  generateExperimentPlan,
} from './ai/planService';
export type {
  GeneratedPlanResult,
  ProjectPlanContext,
  SopImageExtractResult,
} from './ai/planService';

export {
  diagnoseResultPhoto,
  generatePhotoCaption,
  refineStepDescription,
} from './ai/photoService';
export type { PhotoCaptionResult, PhotoDiagnosisResult } from './ai/photoService';

export {
  distillPersonalSop,
  generateStructuredReport,
  parseProtocolToSop,
} from './ai/reportAndSopService';
export type {
  DistillSopResult,
  ParsedSopResult,
  ReportGenerationResult,
} from './ai/reportAndSopService';
