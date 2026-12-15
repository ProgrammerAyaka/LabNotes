import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import appConfig from '../../app.json';
import { CollapsibleSection } from '../components/settings/CollapsibleSection';
import { DataAndStorageCards } from '../components/settings/DataAndStorageCards';
import { testAIConnection } from '../services/aiClient';
import { RestoredBackupPayload } from '../services/backupService';
import { colors, radii, spacing } from '../theme/colors';
import {
  AISettings,
  DEFAULT_AI_SETTINGS,
  Experiment,
  LabProject,
  PersonalSop,
} from '../types/lab';
import { showNotice } from '../utils/confirm';

interface SettingsScreenProps {
  settings: AISettings;
  projects: LabProject[];
  sops: PersonalSop[];
  experiments: Experiment[];
  onSaveSettings: (next: AISettings) => Promise<void>;
  onRestoreBackup: (payload: RestoredBackupPayload) => Promise<void>;
}

const PRESETS = [
  {
    label: '阿里云百炼 / 千问兼容 (DeepSeek v4.1 多模态)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'deepseek-v4.1-flash-1017',
    visionModel: '',
  },
  {
    label: '千问组合 (Qwen-Plus + Qwen-VL-Plus)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    visionModel: 'qwen-vl-plus',
  },
];

type SectionKey = 'ai' | 'backup' | 'storage';

export function SettingsScreen({
  settings,
  projects,
  sops,
  experiments,
  onSaveSettings,
  onRestoreBackup,
}: SettingsScreenProps) {
  const [draft, setDraft] = useState<AISettings>(settings);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testBanner, setTestBanner] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // 默认全部折叠呈条目目录，点哪一项展开哪一项，避免设置页过长
  const [expandedSections, setExpandedSections] = useState<
    Record<SectionKey, boolean>
  >({
    ai: false,
    backup: false,
    storage: false,
  });

  const toggleSection = (key: SectionKey) => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings({
        ...draft,
        baseUrl: draft.baseUrl.trim() || DEFAULT_AI_SETTINGS.baseUrl,
        model: draft.model.trim() || DEFAULT_AI_SETTINGS.model,
        visionModel: draft.visionModel.trim(),
        maxTokens: draft.maxTokens.replace(/[^\d]/g, ''),
        apiKey: draft.apiKey.trim(),
      });
      showNotice('已保存到本机', 'AI 模型配置已安全保存在当前设备本地。');
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('保存失败', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestBanner(null);
    try {
      const res = await testAIConnection({ ...draft, useMockMode: false });
      setTestBanner(res);
    } finally {
      setTesting(false);
    }
  };

  const isRealAIReady = !draft.useMockMode && Boolean(draft.apiKey.trim());
  const aiSummarySubtitle = draft.useMockMode
    ? '当前处于本地演示模式 · 点此配置 API Key'
    : draft.apiKey.trim()
    ? `模型：${draft.model.trim() || DEFAULT_AI_SETTINGS.model}`
    : '已关闭演示模式 · 尚未填写 API Key';

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.kicker}>SETTINGS · 设置与数据管理</Text>
        <Text style={styles.heading}>应用设置</Text>
        <Text style={styles.subtitle}>
          所有实验数据与 API Key 均仅保存在本机，点击下方条目展开配置。
        </Text>

        {/* 1. AI Interface & Model Section */}
        <CollapsibleSection
          icon="sparkles-outline"
          title="AI 接口与模型配置"
          subtitle={aiSummarySubtitle}
          badgeText={
            draft.useMockMode
              ? '演示模式'
              : isRealAIReady
              ? '真实 AI'
              : '待填 Key'
          }
          badgeTone={
            draft.useMockMode
              ? 'amber'
              : isRealAIReady
              ? 'primary'
              : 'amber'
          }
          expanded={expandedSections.ai}
          onToggle={() => toggleSection('ai')}
        >
          {/* Mock Mode Switch */}
          <View style={styles.switchBox}>
            <View style={styles.switchMeta}>
              <Text style={styles.subTitle}>本地演示模式（Mock）</Text>
              <Text style={styles.subDesc}>
                开启时无需 API Key 即可体验完整流程；填好下方 Key 后关闭即启用真实 AI。
              </Text>
            </View>
            <Switch
              value={draft.useMockMode}
              onValueChange={(v) => setDraft((prev) => ({ ...prev, useMockMode: v }))}
              trackColor={{ false: colors.borderStrong, true: colors.primary }}
              thumbColor="#FFFFFF"
            />
          </View>

          {/* Quick Presets */}
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>快捷预设填入</Text>
            <View style={styles.presetList}>
              {PRESETS.map((preset) => (
                <Pressable
                  key={preset.label}
                  style={({ pressed }) => [styles.presetChip, pressed && styles.pressed]}
                  onPress={() =>
                    setDraft((prev) => ({
                      ...prev,
                      baseUrl: preset.baseUrl,
                      model: preset.model,
                      visionModel: preset.visionModel,
                    }))
                  }
                >
                  <Ionicons name="flash-outline" size={14} color={colors.primaryDark} />
                  <Text style={styles.presetChipText}>{preset.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Base URL（OpenAI 兼容接口地址）</Text>
            <TextInput
              style={styles.input}
              value={draft.baseUrl}
              onChangeText={(val) => setDraft((prev) => ({ ...prev, baseUrl: val }))}
              placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1"
              placeholderTextColor={colors.inkMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>API Key（仅存于本机）</Text>
            <View style={styles.passwordWrap}>
              <TextInput
                style={styles.passwordInput}
                value={draft.apiKey}
                onChangeText={(val) => {
                  setDraft((prev) => ({
                    ...prev,
                    apiKey: val,
                    useMockMode: val.trim() ? false : prev.useMockMode,
                  }));
                }}
                placeholder="sk-..."
                placeholderTextColor={colors.inkMuted}
                secureTextEntry={!showKey}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Pressable onPress={() => setShowKey((v) => !v)} hitSlop={8}>
                <Ionicons
                  name={showKey ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={colors.inkMuted}
                />
              </Pressable>
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>主模型（步骤规划 / 碎字润色 / 报告归档）</Text>
            <TextInput
              style={styles.input}
              value={draft.model}
              onChangeText={(val) => setDraft((prev) => ({ ...prev, model: val }))}
              placeholder="deepseek-v4.1-flash-1017"
              placeholderTextColor={colors.inkMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>视觉识图模型（选填，用于看胶图写图注）</Text>
            <TextInput
              style={styles.input}
              value={draft.visionModel}
              onChangeText={(val) =>
                setDraft((prev) => ({ ...prev, visionModel: val }))
              }
              placeholder="留空则直接用主模型识图；若主模型纯文本可填 qwen-vl-plus"
              placeholderTextColor={colors.inkMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Text style={styles.helperText}>
              说明：deepseek-v4.1-flash-1017 本身支持视觉理解，此项留空即可直接由主模型看图。
            </Text>
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>最大输出 Token 上限（选填，留空 = 不设上限）</Text>
            <TextInput
              style={styles.input}
              value={draft.maxTokens}
              onChangeText={(val) =>
                setDraft((prev) => ({
                  ...prev,
                  maxTokens: val.replace(/[^\d]/g, ''),
                }))
              }
              placeholder="留空表示不传 max_tokens（推荐推理/识图模型留空）"
              placeholderTextColor={colors.inkMuted}
              keyboardType="number-pad"
            />
            <Text style={styles.helperText}>
              推理模型在看图时会消耗较多思考 token，留空可由平台按模型默认上限完整输出。如需控费可手动填入（如 8192）。
            </Text>
          </View>

          {testBanner && (
            <View
              style={[
                styles.testBanner,
                testBanner.ok ? styles.testBannerOk : styles.testBannerErr,
              ]}
            >
              <Ionicons
                name={testBanner.ok ? 'checkmark-circle' : 'alert-circle'}
                size={16}
                color={testBanner.ok ? colors.success : colors.danger}
              />
              <Text
                style={[
                  styles.testBannerText,
                  { color: testBanner.ok ? colors.success : colors.danger },
                ]}
              >
                {testBanner.message}
              </Text>
            </View>
          )}

          <View style={styles.btnRow}>
            <Pressable
              style={({ pressed }) => [
                styles.testBtn,
                testing && styles.disabled,
                pressed && styles.pressed,
              ]}
              onPress={handleTest}
              disabled={testing}
            >
              {testing ? (
                <ActivityIndicator size="small" color={colors.primaryDark} />
              ) : (
                <>
                  <Ionicons name="pulse-outline" size={16} color={colors.primaryDark} />
                  <Text style={styles.testBtnText}>测试连接</Text>
                </>
              )}
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.saveBtn,
                saving && styles.disabled,
                pressed && styles.pressed,
              ]}
              onPress={handleSave}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="save-outline" size={16} color="#FFFFFF" />
                  <Text style={styles.saveBtnText}>保存本地配置</Text>
                </>
              )}
            </Pressable>
          </View>
        </CollapsibleSection>

        {/* 2 & 3. Data Backup & Photo Storage Sections */}
        <DataAndStorageCards
          projects={projects}
          sops={sops}
          experiments={experiments}
          settings={settings}
          backupExpanded={expandedSections.backup}
          storageExpanded={expandedSections.storage}
          onToggleBackup={() => toggleSection('backup')}
          onToggleStorage={() => toggleSection('storage')}
          onRestoreComplete={onRestoreBackup}
        />

        {/* Minimal Version Footer */}
        <Text style={styles.versionFooter}>
          LabNotes v{appConfig.expo.version}
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl + 24,
    gap: spacing.md,
  },
  kicker: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.1,
    color: colors.primary,
  },
  heading: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.ink,
    marginTop: -4,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.inkSecondary,
    marginTop: -6,
  },
  switchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: spacing.sm + 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  switchMeta: {
    flex: 1,
    gap: 3,
  },
  subTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  subDesc: {
    fontSize: 11,
    lineHeight: 16,
    color: colors.inkSecondary,
  },
  presetList: {
    gap: 8,
  },
  presetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.md,
    alignSelf: 'flex-start',
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  field: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    fontSize: 14,
    color: colors.ink,
  },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
  },
  passwordInput: {
    flex: 1,
    paddingVertical: 11,
    fontSize: 14,
    color: colors.ink,
  },
  helperText: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkMuted,
  },
  testBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: spacing.sm + 2,
    borderRadius: radii.md,
  },
  testBannerOk: {
    backgroundColor: colors.successSoft,
  },
  testBannerErr: {
    backgroundColor: colors.dangerSoft,
  },
  testBannerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '600',
  },
  btnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: 4,
  },
  testBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#C5E6E0',
  },
  testBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  saveBtn: {
    flex: 1.3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
  },
  saveBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  versionFooter: {
    textAlign: 'center',
    fontSize: 12,
    color: colors.inkMuted,
    marginTop: spacing.sm,
  },
  disabled: {
    opacity: 0.65,
  },
  pressed: {
    opacity: 0.82,
  },
});
