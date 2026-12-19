import { Experiment, LabProject, PersonalSop } from '../types/lab';

export const SAMPLE_PROJECT_ID = 'proj_sample_mmp9_demo';
export const SAMPLE_SOP_ID = 'sop_sample_sdspage_demo';
export const SAMPLE_EXPERIMENT_ID = 'exp_sample_sdspage_demo';

export interface SampleLabPack {
  project: LabProject;
  sop: PersonalSop;
  experiment: Experiment;
}

/**
 * 面向湿实验新手的开箱示例数据包（使用固定 ID，支持幂等加载且绝不覆盖用户真实记录）。
 */
export function buildSampleLabPack(): SampleLabPack {
  const now = new Date();
  const createdAt = new Date(now.getTime() - 2 * 3600 * 1000).toISOString();
  const completedAt = new Date(now.getTime() - 15 * 60 * 1000).toISOString();

  const project: LabProject = {
    id: SAMPLE_PROJECT_ID,
    name: 'MMP9 蛋白表达与纯化（示例项目）',
    description:
      '演示项目：用于体验多日实验连续时间线、SOP 沉淀与归档报告效果，熟悉后可随时删除。',
    createdAt,
    updatedAt: completedAt,
  };

  const sop: PersonalSop = {
    id: SAMPLE_SOP_ID,
    name: 'SDS-PAGE 变性蛋白凝胶电泳（示例 SOP）',
    category: '蛋白表达与电泳',
    version: 1,
    summary:
      '适用于 15–120 kDa 目的蛋白（如 MMP9 催化域）的 10% 分离胶 / 5% 浓缩胶常规检测，内含倍比配方与常见避坑提醒。',
    origin: 'distilled',
    sourceExperimentIds: [SAMPLE_EXPERIMENT_ID],
    keyParameters: [
      '10% 分离胶 + 5% 浓缩胶（1.0 mm 玻璃板）',
      '样品与 5× Loading Buffer 按 4:1 混匀，95°C 金属浴变性 10 min',
      '浓缩胶恒压 80 V 约 25 min，进入分离胶后切 120 V 约 55 min',
      '预染 Marker 上样 5 μL，纯化样品上样 10 μL/孔',
    ],
    pitfalls: [
      '10% APS 需现配或 -20°C 分装冻存，失效会导致分离胶长时间不凝固',
      '上样前短暂离心 10 秒去除管壁液滴，避免加样体积不均或泳道过载拖尾',
      '溴酚蓝前沿距玻璃板底部约 1 cm 时立即停电，防止小分子量条带跑出胶底',
    ],
    recipes: [
      {
        name: '10% 分离胶配方（单块 1.0 mm 胶）',
        baseVolume: '5 mL',
        ingredients: [
          { name: 'ddH2O', amount: '1.9', unit: 'mL', note: '先加去离子水' },
          { name: '30% Acrylamide/Bis', amount: '1.7', unit: 'mL', note: '注意戴手套避光' },
          { name: '1.5 M Tris-HCl (pH 8.8)', amount: '1.3', unit: 'mL' },
          { name: '10% SDS', amount: '50', unit: 'μL' },
          { name: '10% APS（现配）', amount: '50', unit: 'μL', note: '临灌胶前加入' },
          { name: 'TEMED', amount: '2', unit: 'μL', note: '最后加并迅速轻柔混匀' },
        ],
      },
      {
        name: '5% 浓缩胶配方（单块 1.0 mm 胶）',
        baseVolume: '2 mL',
        ingredients: [
          { name: 'ddH2O', amount: '1.4', unit: 'mL' },
          { name: '30% Acrylamide/Bis', amount: '330', unit: 'μL' },
          { name: '1.0 M Tris-HCl (pH 6.8)', amount: '250', unit: 'μL' },
          { name: '10% SDS', amount: '20', unit: 'μL' },
          { name: '10% APS', amount: '20', unit: 'μL' },
          { name: 'TEMED', amount: '2', unit: 'μL' },
        ],
      },
    ],
    steps: [
      {
        id: 'sop_sample_step_1',
        order: 1,
        title: '配制分离胶与浓缩胶并检漏',
        instruction:
          '组装 1.0 mm 制胶架并用 ddH2O 试漏 3 min；按配方依次配制 10% 分离胶并缓慢灌胶，异丙醇液封 25 min 凝固后倒净液封，再灌注 5% 浓缩胶并插入 10 孔梳子。',
        caution: '插梳子时略微倾斜插入，避免梳齿下方产生气泡。',
        photoRequired: false,
        durationMinutes: 25,
      },
      {
        id: 'sop_sample_step_2',
        order: 2,
        title: '蛋白样品变性处理',
        instruction:
          '取 40 μL 镍柱洗脱组分与 10 μL 5× SDS Loading Buffer 混匀，95°C 金属浴加热 10 min，室温冷却后 12,000 rpm 短暂离心 1 min。',
        caution: '务必做好管盖防爆卡扣，防止高温弹盖。',
        photoRequired: false,
        durationMinutes: 10,
      },
      {
        id: 'sop_sample_step_3',
        order: 3,
        title: '装槽、上样与记录泳道顺序',
        instruction:
          '将凝胶装入电泳槽并倒入新鲜 1× Running Buffer，拔出梳子冲洗加样孔。按顺序加入 5 μL Marker 与各组 10 μL 样品，并立即记录泳道编号。',
        caution: '加样枪头深入孔底上方 2 mm 缓慢推液，防止样品串孔。',
        photoRequired: true,
        photoPrompt: '拍一张上样槽或泳道顺序手写草图，防止后续复盘记混泳道',
      },
      {
        id: 'sop_sample_step_4',
        order: 4,
        title: '两段恒压电泳（80 V → 120 V）',
        instruction:
          '先恒压 80 V 电泳约 25 min，待溴酚蓝压成整齐细线进入分离胶后切换 120 V 继续电泳约 55 min，至前沿距底边 1 cm 停电。',
        caution: '观察电极气泡是否均匀，若电流异常偏低需检查内槽是否漏液。',
        photoRequired: false,
        durationMinutes: 55,
      },
      {
        id: 'sop_sample_step_5',
        order: 5,
        title: '考马斯亮蓝染色、脱色与拍照留档',
        instruction:
          '取出凝胶用去离子水漂洗 2 次，快速考染液震荡染色 20 min，更换脱色液脱色至背景清澈后在白光灯箱拍照并做 AI 质检分析。',
        caution: '取胶时用撬板轻撬玻璃板一角，避免撕裂低浓度浓缩胶边缘。',
        photoRequired: true,
        photoPrompt: '在白光灯箱垂直拍摄脱色后的完整蛋白胶图（含 Marker 条带）',
        durationMinutes: 20,
      },
    ],
    createdAt,
    updatedAt: completedAt,
  };

  const experiment: Experiment = {
    id: SAMPLE_EXPERIMENT_ID,
    projectId: SAMPLE_PROJECT_ID,
    sourceSopId: SAMPLE_SOP_ID,
    rawTitle: 'MMP9 镍柱纯化洗脱液 SDS-PAGE 验证',
    title: 'MMP9 镍柱纯化各洗脱组分 SDS-PAGE 验证（示例报告）',
    category: '蛋白表达与电泳',
    purpose:
      '验证 IPTG 诱导表达后经 Ni-NTA 亲和层析不同咪唑浓度洗脱组分中目的蛋白 MMP9（约 42 kDa）的纯度与富集效果。',
    verbalContext:
      '1泳道 Marker，2泳道上清，3泳道流穿，4-6泳道分别为 50/150/250 mM 咪唑洗脱液，各上样 10 μL。',
    planSource: 'sop',
    status: 'archived',
    createdAt,
    updatedAt: completedAt,
    completedAt,
    steps: [
      {
        id: 'exp_sample_step_1',
        order: 1,
        title: '制胶与样品 95°C 变性',
        instruction: '配制 10% 分离胶与 5% 浓缩胶，各组样品与 5× Loading Buffer 混匀后 95°C 加热 10 min。',
        photoRequired: false,
        durationMinutes: 25,
        completed: true,
        completedAt: createdAt,
        rawNotes: [
          {
            id: 'note_sample_1',
            rawText: '10%分离胶25分钟完全凝固，APS新配效果很好',
            createdAt,
          },
        ],
        aiRefinedDescription:
          '配制 10% 分离胶与 5% 浓缩胶（新配 10% APS），分离胶 25 min 完全凝固；各组纯化样品与 5× Loading Buffer 混匀后 95°C 金属浴变性 10 min。',
        photos: [],
      },
      {
        id: 'exp_sample_step_2',
        order: 2,
        title: '按泳道顺序上样并两段电泳',
        instruction: '80 V 浓缩 25 min 后切 120 V 分离 55 min。',
        photoRequired: true,
        photoPrompt: '记录上样泳道编号',
        durationMinutes: 55,
        completed: true,
        completedAt,
        rawNotes: [
          {
            id: 'note_sample_2',
            rawText: '1 Marker 5uL，2裂解上清，3流穿，4-6为50/150/250mM咪唑，各10uL；120V跑了52分钟停电',
            createdAt: completedAt,
          },
        ],
        aiRefinedDescription:
          '依次上样预染 Marker（5 μL，泳道 1）、裂解上清（泳道 2）、流穿液（泳道 3）及 50/150/250 mM 咪唑洗脱组分（泳道 4–6，均 10 μL）；80 V 浓缩后 120 V 电泳 52 min 终止。',
        photos: [],
      },
      {
        id: 'exp_sample_step_3',
        order: 3,
        title: '考染脱色与结果复盘',
        instruction: '快速考染 20 min 后脱色至背景清亮，核对目的条带分子量与杂带情况。',
        photoRequired: true,
        photoPrompt: '拍摄完整蛋白胶图',
        durationMinutes: 20,
        completed: true,
        completedAt,
        rawNotes: [
          {
            id: 'note_sample_3',
            rawText: '250mM咪唑在42kDa处主带很亮纯度目测>85%，150mM有少量杂带，下次考虑先用80mM洗杂',
            createdAt: completedAt,
          },
        ],
        aiRefinedDescription:
          '考马斯亮蓝染色脱色后可见 250 mM 咪唑洗脱组分（泳道 6）于约 42 kDa 处出现清晰高亮的目的条带，纯度估计 >85%；150 mM 组分仍伴随少量非特异性杂带。',
        photos: [],
      },
    ],
    report: {
      generatedAt: completedAt,
      source: 'mock',
      purpose:
        '评估 Ni-NTA 亲和层析不同咪唑梯度洗脱组分中目的蛋白 MMP9（~42 kDa）的回收率与纯度，为下一步超滤浓缩与活性测定提供依据。',
      procedureSummary:
        '采用 10% 分离胶 / 5% 浓缩胶体系（新配 10% APS，25 min 凝固），将裂解上清、流穿液及 50/150/250 mM 咪唑洗脱组分分别变性（95°C, 10 min）并按 10 μL/孔上样，经 80 V 浓缩、120 V 分离 52 min 后进行快速考马斯亮蓝染色与脱色。',
      resultsOverview:
        '泳道 6（250 mM 咪唑洗脱）在约 42 kDa 处呈现单一高亮主带，纯度约 85% 以上，表明目的蛋白成功富集；流穿液中目的条带极弱，说明挂柱效率良好；150 mM 洗脱液（泳道 5）仍含部分杂蛋白。',
      anomaliesAndNotes:
        '本次电泳条带平直、背景清澈，未出现明显拖尾或漏液；唯 150 mM 洗脱阶段杂带偏多，提示洗杂梯度有进一步优化空间。',
      nextSteps:
        '1. 合并 250 mM 高纯度组分进行超滤换液去咪唑，并用 BCA 法定量；2. 下次纯化将洗杂缓冲液咪唑浓度由 50 mM 提高至 80 mM 以进一步去除弱结合杂蛋白。',
    },
  };

  return { project, sop, experiment };
}
