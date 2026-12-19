export interface PhotoDiagnosis {
  analyzedAt: string;
  source: 'vision' | 'context' | 'mock';
  /** 总体质量评估：正常 / 需关注 / 明显异常 */
  assessment: 'normal' | 'warning' | 'issue';
  /** 一句话核心诊断结论 */
  summary: string;
  /** 观察到的图像特征（如条带拖尾、背景偏深、泳道弯曲、菌落均匀等） */
  observations: string[];
  /** 可能原因排查 */
  possibleCauses: string[];
  /** 具体改进与调整建议 */
  suggestions: string[];
}

export interface StepPhoto {
  id: string;
  uri: string;
  createdAt: string;
  /** 用户拍完后附带的原始碎字说明 */
  userNote?: string;
  /** AI 自动生成的规范图注 */
  caption: string;
  /** 图注是否由真实视觉模型识别图像生成，还是由文本上下文/演示模式生成 */
  captionSource: 'vision' | 'context' | 'mock' | 'manual';
  /** P1-2: AI 实验结果质检与排错诊断结果 */
  diagnosis?: PhotoDiagnosis;
}

export interface StepNoteEntry {
  id: string;
  rawText: string;
  createdAt: string;
}

export interface ExperimentStep {
  id: string;
  order: number;
  title: string;
  instruction: string;
  caution?: string;
  photoRequired: boolean;
  photoPrompt?: string;
  /** 可选建议倒计时时长（分钟） */
  durationMinutes?: number;
  completed: boolean;
  completedAt?: string;
  /** 用户在实验台前录入的原始碎字/语音记录 */
  rawNotes: StepNoteEntry[];
  /** AI 结合步骤上下文与碎字补全后的规范实验描述 */
  aiRefinedDescription?: string;
  /** 绑定到本步骤的实验照片 */
  photos: StepPhoto[];
}

export interface StructuredReport {
  generatedAt: string;
  source: 'ai' | 'mock';
  purpose: string;
  procedureSummary: string;
  resultsOverview: string;
  anomaliesAndNotes: string;
  nextSteps: string;
}

export type ExperimentStatus = 'in_progress' | 'archived';

export interface LabProject {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SopRecipeItem {
  name: string;
  amount: string;
  unit: string;
  note?: string;
}

export interface SopRecipe {
  name: string;
  baseVolume: string;
  ingredients: SopRecipeItem[];
}

export interface SopStepTemplate {
  id: string;
  order: number;
  title: string;
  instruction: string;
  caution?: string;
  photoRequired: boolean;
  photoPrompt?: string;
  /** 建议耗时（分钟，供后续 P2 计时器联动） */
  durationMinutes?: number;
}

export interface PersonalSop {
  id: string;
  name: string;
  category: string;
  version: number;
  summary: string;
  /** 来源：历史实验沉淀 / 导入外部 SOP / 手动创建 */
  origin: 'distilled' | 'imported' | 'manual';
  /** 若由同组伙伴分享导入，记录分享署名或备注 */
  sharedBy?: string;
  /** 已融合吸收的历史实验 ID 列表 */
  sourceExperimentIds: string[];
  /** 成功关键参数（如温度、电压、诱导时间、上样量等） */
  keyParameters: string[];
  /** 个人避坑经验（由历史异常与照片排错诊断沉淀） */
  pitfalls: string[];
  /** 标准试剂配方（如琼脂糖凝胶、LB 培养基、缓冲液） */
  recipes: SopRecipe[];
  /** 带必拍打卡点的标准分步清单 */
  steps: SopStepTemplate[];
  createdAt: string;
  updatedAt: string;
}

export interface Experiment {
  id: string;
  projectId?: string;
  sourceSopId?: string;
  rawTitle: string;
  title: string;
  category: string;
  purpose: string;
  verbalContext?: string;
  sopImageUri?: string;
  /** 多张 SOP 参考照片路径（与 sopImageUri 兼容并存） */
  sopImageUris?: string[];
  planSource: 'ai' | 'mock' | 'sop';
  status: ExperimentStatus;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  steps: ExperimentStep[];
  report?: StructuredReport;
}

export type AIMode = 'hosted' | 'custom' | 'mock';

export interface AISettings {
  /** AI 运行模式：hosted=内置免配置中转代理（Web 默认）、custom=自定义 API Key、mock=本地演示模式 */
  aiMode?: AIMode;
  /** 开启演示模式后，即使没有配置 API Key 也可以完整体验 P0 流程（与 aiMode 向下兼容） */
  useMockMode: boolean;
  /** OpenAI 兼容接口地址，默认阿里云百炼 / 千问兼容模式 */
  baseUrl: string;
  /** 本地安全存储的 API Key（仅 custom 模式需要） */
  apiKey: string;
  /** 可选：若服务端内置代理开启了应急访问口令，用户可在此填写 */
  accessCode?: string;
  /** 主模型（步骤规划、碎字润色、报告总结），默认 deepseek-v4.1-flash-1017 */
  model: string;
  /** 可选：专门用于看图写图注的视觉模型（如 qwen-vl-max / qwen-vl-plus）；留空则尝试用主模型 */
  visionModel: string;
  /** 可选：最大输出 Token 上限；留空字符串表示不传 max_tokens（不设上限，推荐推理/识图模型留空） */
  maxTokens: string;
}

export const DEFAULT_AI_SETTINGS: AISettings = {
  aiMode: undefined,
  useMockMode: true,
  baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  apiKey: '',
  accessCode: '',
  model: 'deepseek-v4.1-flash-1017',
  visionModel: '',
  maxTokens: '',
};
