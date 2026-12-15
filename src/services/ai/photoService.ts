import {
  AISettings,
  Experiment,
  ExperimentStep,
  PhotoDiagnosis,
  StepPhoto,
} from '../../types/lab';
import {
  callChatCompletion,
  callChatCompletionDetailed,
  canUseRealAI,
  extractJsonObject,
  getCandidateVisionModels,
  normalizeStringList,
  stripThinkTags,
  toVisionImagePart,
} from './httpClient';
import {
  buildMockDiagnosis,
  buildMockPhotoCaption,
  buildMockRefinedStep,
} from './mockTemplates';

export interface PhotoCaptionResult {
  caption: string;
  refinedStepNote?: string;
  source: 'vision' | 'context' | 'mock';
  fallbackReason?: string;
}

export interface PhotoDiagnosisResult {
  diagnosis: PhotoDiagnosis;
  fallbackReason?: string;
}

interface RawCaptionPayload {
  caption?: string;
  refinedStepNote?: string;
}

interface RawDiagnosisPayload {
  assessment?: string;
  summary?: string;
  observations?: string[];
  possibleCauses?: string[];
  suggestions?: string[];
}

export async function generatePhotoCaption(
  experiment: Experiment,
  step: ExperimentStep,
  userNote: string,
  base64Image: string | undefined,
  mimeType: string | undefined,
  settings: AISettings
): Promise<PhotoCaptionResult> {
  const existingFragments = step.rawNotes.map((n) => n.rawText).join('；');
  const combinedNote = [existingFragments, userNote.trim()]
    .filter(Boolean)
    .join('；');

  if (!canUseRealAI(settings)) {
    return buildMockPhotoCaption(experiment, step, combinedNote);
  }

  const systemPrompt = [
    '你是生物实验记录助手。请根据实验上下文、当前步骤、用户随手记录的碎片文字（以及照片图像，如有），生成规范、简洁、可追溯的实验图注，并顺带将本步骤碎片信息润色为标准实验记录描述。',
    '请严格返回 JSON 对象：',
    '{',
    '  "caption": "规范的中文图注（包含主体、对应步骤、样品/泳道/条件等关键信息，40-90字）",',
    '  "refinedStepNote": "规范的本步骤实验记录描述（去除口语碎片，保留全部具体参数与观察现象）"',
    '}',
  ].join('\n');

  const textContext = [
    `实验名称：${experiment.title}`,
    `当前步骤（第 ${step.order} 步）：${step.title}`,
    `步骤说明：${step.instruction}`,
    step.photoPrompt ? `本步拍照指引：${step.photoPrompt}` : '',
    combinedNote
      ? `学生在实验台前记录的碎字/语音备注：${combinedNote}`
      : '学生暂未填写额外碎字备注。',
  ]
    .filter(Boolean)
    .join('\n');

  if (base64Image) {
    const imagePart = toVisionImagePart({ base64: base64Image, mimeType });
    const candidateVisionModels = getCandidateVisionModels(settings);

    let lastVisionError: unknown = null;
    let failedModelName = candidateVisionModels[0];

    for (const targetModel of candidateVisionModels) {
      failedModelName = targetModel;
      try {
        const { content: raw, finishReason } = await callChatCompletionDetailed(
          settings,
          [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: [imagePart, { type: 'text', text: textContext }],
            },
          ],
          {
            modelOverride: targetModel,
            temperature: 0.25,
            preferNoThinking: true,
          }
        );

        const parsed = extractJsonObject<RawCaptionPayload>(raw, finishReason);
        return {
          caption:
            parsed.caption?.trim() ||
            `${step.title}过程/结果照片留档${combinedNote ? `（${combinedNote}）` : ''}。`,
          refinedStepNote: parsed.refinedStepNote?.trim(),
          source: 'vision',
        };
      } catch (err) {
        lastVisionError = err;
      }
    }

    // 所有候选视觉模型均失败时，降级为基于上下文与碎字生成图注
    try {
      const { content: raw, finishReason } = await callChatCompletionDetailed(
        settings,
        [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `${textContext}\n（提示：本次未附带图像，请仅依据上述步骤上下文和学生备注撰写严谨图注，不要编造未提及的视觉细节。）`,
          },
        ],
        { temperature: 0.25, preferNoThinking: true }
      );
      const parsed = extractJsonObject<RawCaptionPayload>(raw, finishReason);
      const vErr =
        lastVisionError instanceof Error
          ? lastVisionError.message
          : String(lastVisionError);
      return {
        caption:
          parsed.caption?.trim() ||
          `${step.title}留档照片${combinedNote ? `：${combinedNote}` : ''}。`,
        refinedStepNote: parsed.refinedStepNote?.trim(),
        source: 'context',
        fallbackReason: `视觉识图调用失败（模型 ${failedModelName}，原报错：${vErr.slice(0, 220)}）。已自动降级为结合步骤与文字备注生成图注。`,
      };
    } catch (textError) {
      const msg = textError instanceof Error ? textError.message : String(textError);
      return {
        ...buildMockPhotoCaption(experiment, step, combinedNote),
        fallbackReason: `AI 图注生成失败，已用本地规则补全：${msg}`,
      };
    }
  }

  try {
    const { content: raw, finishReason } = await callChatCompletionDetailed(
      settings,
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: textContext },
      ],
      { temperature: 0.25, preferNoThinking: true }
    );
    const parsed = extractJsonObject<RawCaptionPayload>(raw, finishReason);
    return {
      caption:
        parsed.caption?.trim() ||
        `${step.title}留档照片${combinedNote ? `：${combinedNote}` : ''}。`,
      refinedStepNote: parsed.refinedStepNote?.trim(),
      source: 'context',
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ...buildMockPhotoCaption(experiment, step, combinedNote),
      fallbackReason: `AI 图注生成失败，已用本地规则补全：${msg}`,
    };
  }
}

export async function refineStepDescription(
  experiment: Experiment,
  step: ExperimentStep,
  settings: AISettings
): Promise<{ refined: string; source: 'ai' | 'mock'; fallbackReason?: string }> {
  const fragments = step.rawNotes.map((n) => n.rawText.trim()).filter(Boolean);
  if (fragments.length === 0 && step.photos.length === 0) {
    return {
      refined: `已按计划完成「${step.title}」，操作过程无明显异常。`,
      source: 'mock',
    };
  }

  if (!canUseRealAI(settings)) {
    return {
      refined: buildMockRefinedStep(step, fragments),
      source: 'mock',
    };
  }

  const prompt = [
    `实验名称：${experiment.title}`,
    `当前步骤（第 ${step.order} 步）：${step.title}`,
    `预设指引：${step.instruction}`,
    `学生在台前记录的碎字/语音转文字：\n- ${fragments.join('\n- ') || '（无文字备注）'}`,
    step.photos.length > 0
      ? `本步骤已拍照片图注：\n- ${step.photos.map((p) => p.caption).join('\n- ')}`
      : '',
    '请将这些零散记录整理成 1-2 句规范、客观、可复现的中文实验记录正文（直接输出纯文本，不要标题和多余解释，不要编造不存在的参数）。',
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const reply = await callChatCompletion(
      settings,
      [
        {
          role: 'system',
          content:
            '你是生物实验记录润色专家，擅长将学生在实验台前写下的碎片化文字整理为专业、严谨、客观的实验记录句子。',
        },
        { role: 'user', content: prompt },
      ],
      { temperature: 0.2, preferNoThinking: true }
    );
    return { refined: stripThinkTags(reply).trim(), source: 'ai' };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      refined: buildMockRefinedStep(step, fragments),
      source: 'mock',
      fallbackReason: `AI 润色失败，已本地整理：${msg}`,
    };
  }
}

export async function diagnoseResultPhoto(
  experiment: Experiment,
  step: ExperimentStep,
  photo: StepPhoto,
  base64Image: string | undefined,
  mimeType: string | undefined,
  settings: AISettings
): Promise<PhotoDiagnosisResult> {
  if (!canUseRealAI(settings)) {
    return {
      diagnosis: buildMockDiagnosis(experiment, step, photo),
    };
  }

  const systemPrompt = [
    '你是经验丰富的分子生物学/蛋白质纯化/细胞实验质检与排错专家，专门帮生物实验新手分析实验结果照片（如 SDS-PAGE 蛋白胶、Western Blot、琼脂糖核酸电泳胶、细胞显微图、菌落平板、离心管沉淀/上清等）。',
    '请仔细观察照片中的真实视觉特征（如条带清晰度、是否拖尾/弥散/笑脸效应/空白无条带/杂带多/上样过载、背景染色、Marker 分离情况、细胞贴壁状态或污染迹象等），并结合实验背景给出严谨、客观、可落地的排查与改进建议。',
    '切记：不要编造图像里看不到的现象；如果照片较模糊或并非终点结果图，也请如实说明。',
    '请严格返回 JSON 对象：',
    '{',
    '  "assessment": "normal 或 warning 或 issue（normal=整体正常合格，warning=存在轻微瑕疵需留意，issue=存在明显异常需排查）",',
    '  "summary": "一句话核心质检结论（20-50字）",',
    '  "observations": ["观察到的关键图像特征1", "特征2"],',
    '  "possibleCauses": ["可能原因1（如一切正常则写正常依据）", "可能原因2"],',
    '  "suggestions": ["下次实验或下一步的具体排查/调整建议1", "建议2"]',
    '}',
  ].join('\n');

  const contextText = [
    `实验名称：${experiment.title}（分类：${experiment.category}）`,
    `当前步骤：第 ${step.order} 步「${step.title}」`,
    `步骤说明：${step.instruction}`,
    photo.caption ? `已有图注：${photo.caption}` : '',
    photo.userNote ? `学生现场碎字备注：${photo.userNote}` : '',
    step.rawNotes.length > 0
      ? `本步骤全部碎字记录：${step.rawNotes.map((n) => n.rawText).join('；')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const parseDiag = (
    raw: string,
    finishReason: string | undefined,
    source: 'vision' | 'context'
  ): PhotoDiagnosis => {
    const parsed = extractJsonObject<RawDiagnosisPayload>(raw, finishReason);
    const rawLevel = (parsed.assessment || '').toLowerCase().trim();
    const assessment: PhotoDiagnosis['assessment'] =
      rawLevel === 'issue' || rawLevel === 'warning' || rawLevel === 'normal'
        ? rawLevel
        : 'warning';
    return {
      analyzedAt: new Date().toISOString(),
      source,
      assessment,
      summary:
        parsed.summary?.trim() || '已完成照片质量与实验现象初步评估，请查看下方要点。',
      observations: normalizeStringList(parsed.observations, [
        '已结合照片与当前实验步骤进行特征核查。',
      ]),
      possibleCauses: normalizeStringList(parsed.possibleCauses, [
        '未发现明确异常诱因，建议结合对照组继续确认。',
      ]),
      suggestions: normalizeStringList(parsed.suggestions, [
        '保留原图与泳道/样品编号记录，便于与下一次重复实验横向对比。',
      ]),
    };
  };

  if (base64Image) {
    const imagePart = toVisionImagePart({ base64: base64Image, mimeType });
    const candidateModels = getCandidateVisionModels(settings);

    let lastErr: unknown = null;
    let failedModel = candidateModels[0];

    for (const model of candidateModels) {
      failedModel = model;
      try {
        const { content: raw, finishReason } = await callChatCompletionDetailed(
          settings,
          [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: [imagePart, { type: 'text', text: contextText }],
            },
          ],
          { modelOverride: model, temperature: 0.2, preferNoThinking: true }
        );
        return { diagnosis: parseDiag(raw, finishReason, 'vision') };
      } catch (err) {
        lastErr = err;
      }
    }

    const vErr = lastErr instanceof Error ? lastErr.message : String(lastErr);
    try {
      const { content: raw, finishReason } = await callChatCompletionDetailed(
        settings,
        [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `${contextText}\n（提示：本次图片未能送达视觉模型，请基于文字图注和现场碎字记录给出保守的排查建议。）`,
          },
        ],
        { temperature: 0.2, preferNoThinking: true }
      );
      return {
        diagnosis: parseDiag(raw, finishReason, 'context'),
        fallbackReason: `视觉诊断失败（模型 ${failedModel}：${vErr.slice(0, 180)}），已降级为结合文字备注给出排查建议。`,
      };
    } catch (textErr) {
      const msg = textErr instanceof Error ? textErr.message : String(textErr);
      return {
        diagnosis: buildMockDiagnosis(experiment, step, photo),
        fallbackReason: `AI 质检调用失败，已返回本地排查参考：${msg}`,
      };
    }
  }

  return {
    diagnosis: buildMockDiagnosis(experiment, step, photo),
    fallbackReason: '未能读取该照片的本地图像数据，已给出通用排查建议。',
  };
}
