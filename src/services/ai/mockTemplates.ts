import { createId } from '../../storage/storage';
import {
  Experiment,
  ExperimentStep,
  PersonalSop,
  PhotoDiagnosis,
  SopStepTemplate,
  StepPhoto,
  StructuredReport,
} from '../../types/lab';
import type { PhotoCaptionResult } from './photoService';
import type { GeneratedPlanResult } from './planService';

export function buildMockPlan(rawTitle: string, verbalContext: string): GeneratedPlanResult {
  const lower = `${rawTitle} ${verbalContext}`.toLowerCase();
  const contextTip = verbalContext.trim()
    ? `（已结合你的补充：${verbalContext.trim()}）`
    : '';

  if (
    lower.includes('蛋白') ||
    lower.includes('sds') ||
    lower.includes('page') ||
    lower.includes('wb') ||
    lower.includes('western') ||
    lower.includes('跑胶')
  ) {
    return {
      title: `SDS-PAGE 蛋白凝胶电泳（${rawTitle.trim()}）`,
      category: '蛋白分析',
      purpose: `通过 SDS-PAGE 按分子量分离目标蛋白样品，验证样品表达/纯度并留存清晰泳道图谱${contextTip}。`,
      source: 'mock',
      steps: [
        {
          id: createId('step_1'),
          order: 1,
          title: '样品变性与上样顺序规划',
          instruction:
            '按比例加入上样缓冲液（Loading Buffer）并 95–100°C 金属浴加热 5–10 分钟，离心瞬离后确定 1 号至末号泳道的上样顺序。',
          caution: '新手最容易忘记记下每个孔加的是哪个管子，上样前一定先排好 EP 管顺序！',
          photoRequired: true,
          photoPrompt: '拍一张按泳道顺序排好的离心管照片（露出管盖编号），作为后续标注泳道的铁证。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_2'),
          order: 2,
          title: '装胶、加电泳液并检查漏液',
          instruction:
            '将预制胶或自制胶固定在电泳槽内，内槽倒满新鲜电泳液，静止观察 1 分钟确认内槽液面不下降后再加外槽液。',
          caution: '切记先拔梳子再轻轻吹洗加样孔，动作太猛会把孔壁吹歪。',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_3'),
          order: 3,
          title: '依次加入 Marker 与蛋白样品',
          instruction:
            '移液枪头垂直伸入加样孔中上部，缓慢均匀推液，避免气泡冲出样品；空白孔可补等体积 1× Loading Buffer 防止跑偏。',
          caution: '每换一个样品必须更换枪头，并在碎字备注里记下实际每孔上样体积（如 10 μL）。',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_4'),
          order: 4,
          title: '恒压电泳（浓缩胶 → 分离胶）',
          instruction:
            '先用 80 V 跑至溴酚蓝进入分离胶并压成一条细线（约 20–30 min），再调至 120 V 跑至溴酚蓝接近胶底。',
          caution: '通电后立刻观察电极丝是否有细密气泡，确认正负极没接反！',
          photoRequired: true,
          photoPrompt: '记录电泳仪电压/电流显示或预染 Marker 分离状态，确认电泳正常进行。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_5'),
          order: 5,
          title: '撬胶、染色与脱色',
          instruction:
            '切去浓缩胶并在胶右上角切一个小斜角标记方向，放入考马斯亮蓝染色液摇床染色，随后用脱色液脱色至背景清澈。',
          caution: '一定要切角标记泳道 1 的方向，否则脱色后正反面会彻底分不清！',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_6'),
          order: 6,
          title: '凝胶成像与结果留档',
          instruction:
            '将脱色完成的蛋白胶平整放置于白光透射台或凝胶成像仪中，去除表面气泡后拍摄清晰正视图。',
          caution: '尽量正对胶面垂直拍摄，避免反光遮挡目标分子量区域。',
          photoRequired: true,
          photoPrompt: '必拍最终蛋白胶全图！拍摄时顺手用语音/碎字报出：1泳道Marker、其余泳道对应样品名。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
      ],
    };
  }

  if (
    lower.includes('pcr') ||
    lower.includes('琼脂糖') ||
    lower.includes('dna') ||
    lower.includes('核酸')
  ) {
    return {
      title: `PCR 扩增与琼脂糖凝胶电泳（${rawTitle.trim()}）`,
      category: '分子克隆',
      purpose: `对目标基因片段进行 PCR 扩增，并通过琼脂糖凝胶电泳检验条带大小与特异性${contextTip}。`,
      source: 'mock',
      steps: [
        {
          id: createId('step_1'),
          order: 1,
          title: '冰上配制 PCR 反应体系',
          instruction:
            '按配方依次加入 ddH2O、Buffer/MasterMix、上下游引物、模板 DNA 与聚合酶，轻弹混匀并短暂离心至管底。',
          caution: '务必保留一个不加模板的阴性对照（NTC），防止污染查不出来。',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_2'),
          order: 2,
          title: '上机设置退火温度与循环数',
          instruction:
            '将 PCR 管放入 PCR 仪，核对预变性、退火温度（Tm）与延伸时间，并确认热盖温度已开启。',
          caution: '延伸时间通常按 1 kb / 30–60 秒估算（视酶说明书而定），别设太短。',
          photoRequired: true,
          photoPrompt: '拍摄 PCR 仪屏幕上的完整程序参数（变性/退火温度、延伸时间与循环数）留档。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_3'),
          order: 3,
          title: '配制 1% 琼脂糖凝胶并倒胶',
          instruction:
            '称取琼脂糖加入 1× TAE 缓冲液微波加热至完全透明，稍凉至约 55°C 后加入核酸染料混匀，倒入制胶槽插好梳子。',
          caution: '液面不能太烫时加染料，倒胶时用枪头把气泡赶到边缘。',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_4'),
          order: 4,
          title: '点样与琼脂糖电泳',
          instruction:
            '放入电泳槽，1 号孔加 DNA Marker，其余孔依次加入 PCR 产物，120 V 电泳 20–30 分钟。',
          caution: '记清楚 Marker 型号（如 DL2000 还是 DL5000）以及每个孔的样品编号。',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_5'),
          order: 5,
          title: '紫外/蓝光凝胶成像留档',
          instruction:
            '将胶移入凝胶成像系统曝光成像，核对目的条带大小是否与预期一致、阴性对照是否干净。',
          caution: '紫外操作注意防护，拍摄完尽快保存清晰高对比度图像。',
          photoRequired: true,
          photoPrompt: '必拍凝胶成像结果图，并在备注中写明 Marker 规格及从左到右各泳道样品名称。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
      ],
    };
  }

  if (lower.includes('细胞') || lower.includes('传代') || lower.includes('复苏')) {
    return {
      title: `细胞状态检查与传代培养（${rawTitle.trim()}）`,
      category: '细胞培养',
      purpose: `在无菌条件下评估细胞汇合度与形态状态，完成消化传代以维持良好对数生长期${contextTip}。`,
      source: 'mock',
      steps: [
        {
          id: createId('step_1'),
          order: 1,
          title: '显微镜观察传代前细胞状态',
          instruction:
            '在倒置显微镜下检查细胞汇合度（通常 80%–90% 适合传代）、贴壁形态以及培养基是否浑浊污染。',
          caution: '培养基发黄但清澈多为代谢产酸，若发浑有黑点需警惕细菌污染。',
          photoRequired: true,
          photoPrompt: '用手机对准目镜或用显微成像拍摄传代前细胞密度与形态图，记录大概汇合度（如 85%）。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_2'),
          order: 2,
          title: '超净台无菌准备与试剂预温',
          instruction:
            '紫外照射超净台后通风，75% 酒精擦拭台面与双手；提前将 PBS、完全培养基和胰酶预温至 37°C。',
          caution: '进入超净台的每个瓶子外壁都要喷酒精擦拭，动作避开瓶口正上方。',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_3'),
          order: 3,
          title: 'PBS 润洗与胰酶消化',
          instruction:
            '弃去旧培养基，沿皿壁轻缓加入 PBS 润洗 1–2 次后吸弃，加入适量胰酶放入培养箱消化 1–3 分钟。',
          caution: '不同细胞耐受胰酶时间差异很大，看到细胞变圆、轻拍即可脱落就立刻终止！',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_4'),
          order: 4,
          title: '终止消化、离心与重悬分瓶',
          instruction:
            '加入含血清完全培养基终止消化，轻柔吹打成单细胞悬液，离心去上清后按比例（如 1:3）接种至新培养皿并标记名称、代次与日期。',
          caution: '吹打尽量避免产生大量气泡，培养皿侧面和盖子都写上细胞名+代次+日期。',
          photoRequired: true,
          photoPrompt: '拍摄写好标记的新培养皿/培养瓶，或拍摄传代后刚铺板的均匀分布显微图。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
      ],
    };
  }

  return {
    title: `${rawTitle.trim()} 实验执行计划`,
    category: '生物湿实验',
    purpose: `规范完成「${rawTitle.trim()}」实验操作，确保关键过程与结果均有图文留档${contextTip}。`,
    source: 'mock',
    steps: [
      {
        id: createId('step_1'),
        order: 1,
        title: '实验台准备、试剂核对与样品编号',
        instruction:
          '核对所需试剂名称、浓度与有效期，提前给所有离心管/耗材清晰编号，避免操作中途拿混。',
        caution: '新手最容易省掉提前贴标签的步骤，强烈建议先编号再加样。',
        photoRequired: true,
        photoPrompt: '拍摄排好顺序的样品管及关键试剂瓶标签，留存批号与分组对应关系。',
        completed: false,
        rawNotes: [],
        photos: [],
      },
      {
        id: createId('step_2'),
        order: 2,
        title: '体系配制与样品处理',
        instruction:
          '按照实验室常规顺序依次加样与混匀，随时在下方碎字区记下实际加入体积、时间或现场调整的参数。',
        caution: '每步加样后及时换枪头，若有体积或时间偏差务必立刻随手记一笔。',
        photoRequired: false,
        completed: false,
        rawNotes: [],
        photos: [],
      },
      {
        id: createId('step_3'),
        order: 3,
        title: '核心反应 / 孵育 / 仪器运行',
        instruction:
          '将处理好的样品置于对应设备（金属浴、摇床、离心机或电泳仪等），核对温度、转速与时长设置。',
        caution: '离心机放管前务必对称配平，确认转速单位是 rpm 还是 rcf (×g)。',
        photoRequired: true,
        photoPrompt: '拍摄仪器参数面板或中间反应现象（颜色变化、沉淀状态等）留档。',
        completed: false,
        rawNotes: [],
        photos: [],
      },
      {
        id: createId('step_4'),
        order: 4,
        title: '结果检测与最终现象采集',
        instruction:
          '完成终点检测或观察，记录实验现象，并与预期结果或对照组进行初步比对。',
        caution: '无论结果成功与否都要拍图留存，异常图对下次排错极有价值。',
        photoRequired: true,
        photoPrompt: '必拍最终实验结果全貌图，并补充说明对照组与实验组的位置对应关系。',
        completed: false,
        rawNotes: [],
        photos: [],
      },
      {
        id: createId('step_5'),
        order: 5,
        title: '样品保存与台面清理',
        instruction:
          '将剩余样品妥善标记后放回 4°C / -20°C / -80°C 冰箱，归位移液枪并清理生物垃圾。',
        caution: '在备注中写一句“样品存放位置（如 2号冰箱第3层）”，防止一周后找不到。',
        photoRequired: false,
        completed: false,
        rawNotes: [],
        photos: [],
      },
    ],
  };
}

export function buildMockPhotoCaption(
  experiment: Experiment,
  step: ExperimentStep,
  combinedNote: string
): PhotoCaptionResult {
  const cleanNote = combinedNote.trim();
  const caption = cleanNote
    ? `【${step.title}】${experiment.title}过程留档图。现场记录：${cleanNote}。`
    : `【${step.title}】${experiment.title}关键打卡点留档图（对应指引：${step.photoPrompt || '记录当前步骤实际状态'}）。`;

  const refinedStepNote = cleanNote
    ? `在「${step.title}」步骤中完成操作并拍照留档，现场实测/备注信息为：${cleanNote}。`
    : `已完成「${step.title}」并拍摄关键状态照片归档。`;

  return {
    caption,
    refinedStepNote,
    source: 'mock',
  };
}

export function buildMockRefinedStep(step: ExperimentStep, fragments: string[]): string {
  const joined = fragments.join('；');
  const photoSuffix =
    step.photos.length > 0 ? `本步骤共采集实验照片 ${step.photos.length} 张用于结果溯源。` : '';
  if (!joined) {
    return `已执行「${step.title}」。${photoSuffix}`;
  }
  return `在「${step.title}」步骤中，按流程操作并记录实际细节：${joined}。${photoSuffix}`;
}

export function buildMockReport(experiment: Experiment): StructuredReport {
  const completedSteps = experiment.steps.filter((s) => s.completed);
  const uncompletedSteps = experiment.steps.filter((s) => !s.completed);
  const missingPhotoSteps = experiment.steps.filter(
    (s) => s.photoRequired && s.photos.length === 0
  );
  const allPhotos = experiment.steps.flatMap((s) =>
    s.photos.map((p) => ({ stepTitle: s.title, stepOrder: s.order, photo: p }))
  );

  const procedureLines = experiment.steps.map((s) => {
    const desc =
      s.aiRefinedDescription ||
      s.rawNotes.map((n) => n.rawText).join('；') ||
      (s.completed ? '按预设指引完成操作。' : '未标记完成。');
    return `${s.order}. ${s.title}（${s.completed ? '已完成' : '未完成'}）：${desc}`;
  });

  const resultsOverview =
    allPhotos.length > 0
      ? `本次实验共采集并绑定了 ${allPhotos.length} 张关键过程/结果照片：\n` +
        allPhotos
          .map(
            (item, idx) =>
              `• 图 ${idx + 1}（第 ${item.stepOrder} 步·${item.stepTitle}）：${item.photo.caption}`
          )
          .join('\n')
      : '本次实验未上传过程或结果照片，建议下次至少在标有「必拍打卡点」的步骤留存图像证据。';

  const anomalyParts: string[] = [];
  if (uncompletedSteps.length > 0) {
    anomalyParts.push(
      `以下 ${uncompletedSteps.length} 个步骤未勾选完成：${uncompletedSteps.map((s) => `第${s.order}步「${s.title}」`).join('、')}。`
    );
  }
  if (missingPhotoSteps.length > 0) {
    anomalyParts.push(
      `以下必拍打卡点暂缺照片：${missingPhotoSteps.map((s) => `第${s.order}步「${s.title}」`).join('、')}。`
    );
  }
  const anomalyKeywords = ['气泡', '漏', '异常', '偏', '拖尾', '污染', '晚', '忘', '少', '没'];
  const flaggedNotes = experiment.steps.flatMap((s) =>
    s.rawNotes
      .filter((n) => anomalyKeywords.some((kw) => n.rawText.includes(kw)))
      .map((n) => `第${s.order}步「${s.title}」备注提及：“${n.rawText}”`)
  );
  if (flaggedNotes.length > 0) {
    anomalyParts.push(`现场备注中检测到需关注的情况：\n• ${flaggedNotes.join('\n• ')}`);
  }

  const diagnosedAlerts = allPhotos
    .filter((item) => item.photo.diagnosis && item.photo.diagnosis.assessment !== 'normal')
    .map(
      (item) =>
        `第${item.stepOrder}步「${item.stepTitle}」照片质检：${item.photo.diagnosis!.summary}`
    );
  if (diagnosedAlerts.length > 0) {
    anomalyParts.push(`照片 AI 质检发现的异常：\n• ${diagnosedAlerts.join('\n• ')}`);
  }

  return {
    generatedAt: new Date().toISOString(),
    source: 'mock',
    purpose: experiment.purpose,
    procedureSummary: `本次实验共规划 ${experiment.steps.length} 步，实际勾选完成 ${completedSteps.length} 步：\n${procedureLines.join('\n')}`,
    resultsOverview,
    anomaliesAndNotes:
      anomalyParts.length > 0
        ? anomalyParts.join('\n')
        : '全流程按计划推进，所有必拍照片打卡点均已留档，未记录明显操作异常。',
    nextSteps:
      '1. 如需用于组会汇报，可核对下方每张图注中的泳道/样品编号是否准确。\n2. 可点击下方「沉淀到 SOP 技能库」，将本次实测参数与避坑经验固化为个人标准 SOP。',
  };
}

export function buildMockDiagnosis(
  experiment: Experiment,
  step: ExperimentStep,
  photo: StepPhoto
): PhotoDiagnosis {
  const hay = `${experiment.title} ${step.title} ${photo.caption} ${photo.userNote ?? ''}`.toLowerCase();

  if (
    hay.includes('蛋白') ||
    hay.includes('sds') ||
    hay.includes('page') ||
    hay.includes('胶') ||
    hay.includes('wb')
  ) {
    return {
      analyzedAt: new Date().toISOString(),
      source: 'mock',
      assessment: 'warning',
      summary: '演示模式质检：泳道分离基本清晰，建议核查条带是否轻微拖尾与上样量是否偏高。',
      observations: [
        'Marker 与样品泳道整体迁移方向一致，未见明显反接电极导致的空白胶。',
        '高丰度样品泳道边缘易出现轻微拖尾或弥散（建议结合真实 AI 视觉模型精查原图）。',
      ],
      possibleCauses: [
        '样品总蛋白上样量偏高或 SDS-Loading Buffer 还原不充分（煮沸时间不足）。',
        '分离胶阶段电压偏高引起产热不均，易出现轻微“笑脸效应”或条带变宽。',
      ],
      suggestions: [
        '下次上样前先稀释样品或将单孔上样量控制在 10–20 μg，并在 95°C 金属浴充分变性 8–10 分钟。',
        '浓缩胶坚持 80 V 压成细线后再切 120 V，必要时将电泳槽置于冰浴中降温。',
      ],
    };
  }

  if (hay.includes('pcr') || hay.includes('琼脂糖') || hay.includes('dna')) {
    return {
      analyzedAt: new Date().toISOString(),
      source: 'mock',
      assessment: 'warning',
      summary: '演示模式质检：建议重点核对目的条带大小、阴性对照是否干净及引物二聚体。',
      observations: [
        '凝胶背景对比度良好，可清晰辨识泳道分布。',
        '底部若存在较亮小片段条带通常为引物二聚体（真实 AI 模式下将直接识图判读）。',
      ],
      possibleCauses: [
        '退火温度偏低或循环数过多易导致非特异性杂带。',
        '若目的条带偏暗，可能与模板量不足或延伸时间偏短有关。',
      ],
      suggestions: [
        '若出现杂带，尝试将退火温度梯度提高 2–4°C（Touchdown PCR 效果更佳）。',
        '确保阴性对照（NTC）泳道无条带，若有条带需更换 ddH2O 与引物分装。',
      ],
    };
  }

  return {
    analyzedAt: new Date().toISOString(),
    source: 'mock',
    assessment: 'normal',
    summary: '演示模式质检：当前过程/结果留档图像完整，建议开启真实 AI 模型获取精细图像诊断。',
    observations: [
      `照片已准确关联至第 ${step.order} 步「${step.title}」。`,
      '构图清晰可供复盘，连接真实多模态模型后可自动识别具体实验异常细节。',
    ],
    possibleCauses: ['当前为本地演示模式，未调用云端视觉推理。'],
    suggestions: [
      '确认照片中样品编号、对照组与实验组位置均在图注中写清。',
      '前往「AI 设置」启用真实模型后点击「重新诊断」，即可获得针对胶图/细胞的真实视觉排错。',
    ],
  };
}

export function buildMockImportedSop(
  rawText: string
): Omit<PersonalSop, 'id' | 'createdAt' | 'updatedAt'> {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const firstLine = lines[0]?.slice(0, 28) || '导入的实验室标准 SOP';
  const extractedSteps: SopStepTemplate[] =
    lines.length >= 2
      ? lines.slice(0, 7).map((line, idx) => ({
          id: createId(`sop_step_${idx + 1}`),
          order: idx + 1,
          title: line.slice(0, 20),
          instruction: line,
          photoRequired: idx === 0 || idx === Math.min(lines.length, 7) - 1,
          photoPrompt:
            idx === 0 || idx === Math.min(lines.length, 7) - 1
              ? '拍摄本关键节点的样品状态或实验结果图留档。'
              : undefined,
        }))
      : [
          {
            id: createId('sop_step_1'),
            order: 1,
            title: '核对试剂与样品编号',
            instruction: rawText.trim() || '按导入 Protocol 提前配齐试剂并标记管号。',
            caution: '先标记管号再加样，避免混淆对照组与实验组。',
            photoRequired: true,
            photoPrompt: '拍摄排好顺序的离心管与试剂标签。',
          },
          {
            id: createId('sop_step_2'),
            order: 2,
            title: '按 Protocol 执行核心操作',
            instruction: '严格控制温度、转速与反应时间，并随时记下实测微调参数。',
            photoRequired: false,
          },
          {
            id: createId('sop_step_3'),
            order: 3,
            title: '结果成像与留档质检',
            instruction: '完成终点观察或凝胶成像，并用 AI 质检核查异常现象。',
            photoRequired: true,
            photoPrompt: '拍摄清晰正面结果全图并标注泳道/分组。',
          },
        ];

  return {
    name: firstLine,
    category: '导入 SOP',
    version: 1,
    summary: '由外部 Protocol 文本/照片解析生成的分步执行 SOP（演示模式解析，连接真实 AI 可提取全部配方与精细参数）。',
    origin: 'imported',
    sourceExperimentIds: [],
    keyParameters: ['严格按原 Protocol 标注的温度、时间与体积执行'],
    pitfalls: ['新手操作前先确认所有必拍打卡点与对照样品设置'],
    recipes: [],
    steps: extractedSteps,
  };
}

export function buildMockDistilledSop(
  experiments: Experiment[],
  existingSop: PersonalSop | null,
  absorbedIds: string[],
  nextVersion: number
): Omit<PersonalSop, 'id' | 'createdAt' | 'updatedAt'> {
  const latest = experiments[0];
  const baseSteps: SopStepTemplate[] =
    latest && latest.steps.length > 0
      ? latest.steps.map((s, idx) => ({
          id: createId(`sop_step_${idx + 1}`),
          order: idx + 1,
          title: s.title,
          instruction: s.aiRefinedDescription || s.instruction,
          caution: s.caution,
          photoRequired: s.photoRequired,
          photoPrompt: s.photoPrompt,
        }))
      : existingSop?.steps ?? [];

  const collectedPitfalls = new Set<string>(existingSop?.pitfalls ?? []);
  experiments.forEach((exp) => {
    exp.steps.forEach((s) => {
      if (s.caution) collectedPitfalls.add(s.caution);
      s.photos.forEach((p) => {
        if (p.diagnosis && p.diagnosis.assessment !== 'normal') {
          p.diagnosis.suggestions.forEach((sg) => collectedPitfalls.add(sg));
        }
      });
    });
  });

  const collectedParams = new Set<string>(existingSop?.keyParameters ?? []);
  experiments.forEach((exp) => {
    exp.steps.forEach((s) => {
      s.rawNotes.slice(0, 2).forEach((n) => {
        if (n.rawText.trim().length <= 60) {
          collectedParams.add(`${s.title}：${n.rawText.trim()}`);
        }
      });
    });
  });

  return {
    name:
      existingSop?.name ||
      `${latest?.category || '生物实验'} · 个人标准 SOP`,
    category: existingSop?.category || latest?.category || '生物湿实验',
    version: nextVersion,
    summary: `融合了 ${absorbedIds.length} 次实战实验经验沉淀而成的个人专属 SOP，可直接一键复用。`,
    origin: 'distilled',
    sourceExperimentIds: absorbedIds,
    keyParameters: Array.from(collectedParams).slice(0, 8),
    pitfalls: Array.from(collectedPitfalls).slice(0, 8),
    recipes: existingSop?.recipes ?? [],
    steps: baseSteps,
  };
}
