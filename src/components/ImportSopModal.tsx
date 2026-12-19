import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { LabImage } from './LabImage';
import { IMAGE_QUALITY_PRESETS } from '../config/imageConfig';
import { parseProtocolToSop, VisionImageInput } from '../services/aiClient';
import {
  ParsedSharedSopResult,
  pickSopDocumentFile,
  tryParseSharedSop,
} from '../services/sopShare';
import { pickWebImages } from '../services/webCameraPicker';
import { compressWebImage } from '../services/webImageCompressor';
import { createId } from '../storage/storage';
import { colors, radii, spacing } from '../theme/colors';
import { AISettings, PersonalSop } from '../types/lab';
import { showNotice } from '../utils/confirm';

const MAX_SOP_PHOTOS = 10;

interface PickedSopPhoto {
  id: string;
  uri: string;
  base64?: string;
  mimeType?: string;
}

interface ImportSopModalProps {
  visible: boolean;
  settings: AISettings;
  onClose: () => void;
  onSopCreated: (sop: PersonalSop, startImmediately: boolean) => void;
}

export function ImportSopModal({
  visible,
  settings,
  onClose,
  onSopCreated,
}: ImportSopModalProps) {
  const [rawText, setRawText] = useState('');
  const [importedFileName, setImportedFileName] = useState<string | null>(null);
  const [pickedImages, setPickedImages] = useState<PickedSopPhoto[]>([]);
  const [parsing, setParsing] = useState(false);

  // 实时 0-Token 检测是否包含 LabNotes 标准分享格式（口令 / 双模 .md / .json）
  const detectedLossless = useMemo<ParsedSharedSopResult | null>(
    () => tryParseSharedSop(rawText),
    [rawText]
  );

  const resetForm = () => {
    setRawText('');
    setImportedFileName(null);
    setPickedImages([]);
  };

  const handlePasteFromClipboard = async () => {
    try {
      const clip = await Clipboard.getStringAsync();
      if (!clip.trim()) {
        showNotice('剪贴板为空', '请先在微信里长按复制同学发来的 SOP 口令或文字。');
        return;
      }
      setRawText(clip);
      setImportedFileName(null);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('读取剪贴板失败', msg);
    }
  };

  const handlePickDocumentFile = async () => {
    try {
      const res = await pickSopDocumentFile();
      if (res.canceled || !res.content) return;
      setRawText(res.content);
      setImportedFileName(res.fileName || '已选 SOP 文件');
      setPickedImages([]);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('读取文件失败', msg);
    }
  };

  const handlePickPhoto = async (source: 'camera' | 'library') => {
    try {
      const remaining = MAX_SOP_PHOTOS - pickedImages.length;
      if (remaining <= 0) {
        showNotice('已达图片数量上限', `单次最多支持上传 ${MAX_SOP_PHOTOS} 张 SOP 照片，可先移除部分图片再添加。`);
        return;
      }

      if (Platform.OS === 'web') {
        const webAssets = await pickWebImages(source, {
          multiple: source === 'library',
          maxCount: remaining,
        });
        if (webAssets.length === 0) return;

        const added: PickedSopPhoto[] = [];
        for (const asset of webAssets) {
          const compressed = await compressWebImage(
            asset.uri,
            IMAGE_QUALITY_PRESETS.balanced,
            { mimeType: asset.mimeType, needBase64: true }
          );
          added.push({
            id: createId('sop_img'),
            uri: asset.uri,
            base64: compressed.base64,
            mimeType: compressed.mimeType,
          });
        }
        if (added.length > 0) {
          setPickedImages((prev) => [...prev, ...added]);
        }
        return;
      }

      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          showNotice('需要相机权限', '请在系统设置中允许 LabNotes 使用相机拍摄 Protocol。');
          return;
        }
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          showNotice('需要相册权限', '请在系统设置中允许 LabNotes 访问相册。');
          return;
        }
      }

      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ['images'],
              quality: 0.45,
              base64: true,
              allowsEditing: false,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              quality: 0.45,
              base64: true,
              allowsEditing: false,
              allowsMultipleSelection: true,
              orderedSelection: true,
              selectionLimit: remaining,
            });

      if (result.canceled || !result.assets || result.assets.length === 0) return;

      const added: PickedSopPhoto[] = result.assets
        .slice(0, remaining)
        .filter((asset) => Boolean(asset.uri))
        .map((asset) => ({
          id: createId('sop_img'),
          uri: asset.uri,
          base64: asset.base64 ?? undefined,
          mimeType: asset.mimeType ?? 'image/jpeg',
        }));

      if (added.length === 0) return;

      setPickedImages((prev) => [...prev, ...added]);

      if (result.assets.length > remaining) {
        showNotice(
          '已按上限截取图片',
          `最多支持上传 ${MAX_SOP_PHOTOS} 张 SOP 照片，已自动保留前 ${remaining} 张。`
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('读取图片失败', msg);
    }
  };

  const handleRemovePickedPhoto = (photoId: string) => {
    setPickedImages((prev) => prev.filter((item) => item.id !== photoId));
  };

  const handleImport = async (startImmediately: boolean) => {
    // 优先走 0-Token 本地无损导入（不消耗 AI 额度，毫秒级完成）
    if (detectedLossless) {
      const freshSop: PersonalSop = {
        ...detectedLossless.sop,
        id: createId('sop'),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      resetForm();
      onSopCreated(freshSop, startImmediately);
      onClose();
      return;
    }

    const visionImages: VisionImageInput[] = pickedImages
      .filter((img): img is PickedSopPhoto & { base64: string } =>
        Boolean(img.base64?.trim())
      )
      .map((img) => ({
        base64: img.base64,
        mimeType: img.mimeType ?? 'image/jpeg',
      }));

    if (!rawText.trim() && visionImages.length === 0) {
      showNotice(
        '请提供 SOP 内容',
        '可以选择同学发来的 .md / .json 文件、粘贴微信分享口令，或拍照/多选照片/粘贴普通 Protocol 文字。'
      );
      return;
    }

    setParsing(true);
    try {
      const result = await parseProtocolToSop(
        rawText,
        visionImages,
        settings
      );

      const now = new Date().toISOString();
      const created: PersonalSop = {
        ...result.sopDraft,
        id: createId('sop'),
        createdAt: now,
        updatedAt: now,
      };

      resetForm();
      onSopCreated(created, startImmediately);
      onClose();

      if (result.fallbackReason) {
        showNotice('SOP 解析提示', result.fallbackReason);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('解析 Protocol 失败', msg);
    } finally {
      setParsing(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerMeta}>
              <Text style={styles.title}>导入 SOP / 接收同学分享</Text>
              <Text style={styles.subtitle}>
                支持 LabNotes 分享文件（.md/.json）与微信口令 0 Token 秒导入，也支持普通文本与拍照 AI 拆解
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={20} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
          >
            {/* Fast Zero-Token Import Row: File Picker + Clipboard Paste */}
            <Text style={styles.label}>快捷导入同学分享的 SOP（0 Token 无损）</Text>
            <View style={styles.photoBtnRow}>
              <Pressable
                style={[styles.photoBtn, styles.shareFastBtn]}
                onPress={handlePickDocumentFile}
                disabled={parsing}
              >
                <Ionicons name="document-outline" size={16} color="#2B3A8A" />
                <Text style={[styles.photoBtnText, { color: '#2B3A8A' }]}>
                  选 .md / .json 文件
                </Text>
              </Pressable>
              <Pressable
                style={[styles.photoBtn, styles.shareFastBtn]}
                onPress={handlePasteFromClipboard}
                disabled={parsing}
              >
                <Ionicons name="clipboard-outline" size={16} color="#2B3A8A" />
                <Text style={[styles.photoBtnText, { color: '#2B3A8A' }]}>
                  一键粘贴微信口令
                </Text>
              </Pressable>
            </View>

            {/* Instant Zero-Token Detection Banner */}
            {detectedLossless && (
              <View style={styles.detectedCard}>
                <View style={styles.detectedTop}>
                  <Ionicons name="checkmark-circle" size={17} color={colors.success} />
                  <Text style={styles.detectedHeading}>
                    已识别 LabNotes 标准 SOP（0 Token 无损秒导入）
                  </Text>
                </View>
                <Text style={styles.detectedName}>
                  {detectedLossless.sop.name}（v{detectedLossless.sop.version} ·{' '}
                  {detectedLossless.sop.category}）
                </Text>
                <Text style={styles.detectedMeta}>
                  包含：{detectedLossless.sop.steps.length} 步 ·{' '}
                  {detectedLossless.sop.steps.filter((s) => s.photoRequired).length} 必拍
                  {detectedLossless.sop.recipes.length > 0
                    ? ` · ${detectedLossless.sop.recipes.length} 配方`
                    : ''}
                  {detectedLossless.sop.pitfalls.length > 0
                    ? ` · ${detectedLossless.sop.pitfalls.length} 避坑`
                    : ''}
                </Text>
                {detectedLossless.sharedBy ? (
                  <Text style={styles.detectedSharer}>
                    分享署名：{detectedLossless.sharedBy}
                    {detectedLossless.sharedNote ? `（${detectedLossless.sharedNote}）` : ''}
                  </Text>
                ) : null}
              </View>
            )}

            {importedFileName && (
              <View style={styles.fileChipRow}>
                <Ionicons name="document-text" size={15} color={colors.primaryDark} />
                <Text style={styles.fileChipText} numberOfLines={1}>
                  已读取文件：{importedFileName}
                </Text>
                <Pressable
                  onPress={() => {
                    setImportedFileName(null);
                    setRawText('');
                  }}
                  hitSlop={8}
                >
                  <Ionicons name="close-circle" size={17} color={colors.inkMuted} />
                </Pressable>
              </View>
            )}

            {/* Photo Protocol Capture (P1-1 AI OCR, Multi-Photo Support) */}
            <View style={styles.textHeaderRow}>
              <Text style={styles.label}>
                或拍照上传纸质 / 屏幕 Protocol（支持多张合并识图）
              </Text>
              {pickedImages.length > 0 && (
                <Pressable onPress={() => setPickedImages([])} hitSlop={6}>
                  <Text style={styles.clearLink}>清空图片</Text>
                </Pressable>
              )}
            </View>
            <View style={styles.photoBtnRow}>
              <Pressable
                style={styles.photoBtn}
                onPress={() => handlePickPhoto('camera')}
                disabled={parsing}
              >
                <Ionicons name="camera-outline" size={16} color={colors.primaryDark} />
                <Text style={styles.photoBtnText}>
                  {pickedImages.length > 0 ? '继续拍下一页' : '拍纸质 SOP'}
                </Text>
              </Pressable>
              <Pressable
                style={styles.photoBtn}
                onPress={() => handlePickPhoto('library')}
                disabled={parsing}
              >
                <Ionicons name="images-outline" size={16} color={colors.primaryDark} />
                <Text style={styles.photoBtnText}>
                  {pickedImages.length > 0 ? '继续相册加图' : '相册多选图片'}
                </Text>
              </Pressable>
            </View>

            {pickedImages.length > 0 && (
              <View style={styles.previewBox}>
                <Text style={styles.previewCountText}>
                  已选 {pickedImages.length}/{MAX_SOP_PHOTOS} 张 Protocol 照片，解析时将按顺序合并识图
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.previewStrip}
                >
                  {pickedImages.map((img, idx) => (
                    <View key={img.id} style={styles.previewItem}>
                      <LabImage source={{ uri: img.uri }} style={styles.previewImg} />
                      <View style={styles.pageBadge}>
                        <Text style={styles.pageBadgeText}>P{idx + 1}</Text>
                      </View>
                      <Pressable
                        style={styles.removeImgBtn}
                        onPress={() => handleRemovePickedPhoto(img.id)}
                        hitSlop={6}
                      >
                        <Ionicons name="close-circle" size={18} color="#FFFFFF" />
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Text Protocol / Passcode Box */}
            <View style={styles.textHeaderRow}>
              <Text style={styles.label}>粘贴口令或普通 Protocol 文字</Text>
              {rawText.length > 0 && (
                <Pressable onPress={resetForm} hitSlop={6}>
                  <Text style={styles.clearLink}>清空</Text>
                </Pressable>
              )}
            </View>
            <ScrollView
              style={styles.textScrollBox}
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
            >
              <TextInput
                style={styles.textInput}
                value={rawText}
                onChangeText={(val) => {
                  setRawText(val);
                  if (!val) setImportedFileName(null);
                }}
                placeholder="粘贴微信里的 LabNotes 分享口令（自动 0 Token 识别），或粘贴课题组/文献里的普通长段 Protocol..."
                placeholderTextColor={colors.inkMuted}
                multiline
                scrollEnabled={false}
              />
            </ScrollView>

            {parsing && (
              <View style={styles.busyBox}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={styles.busyText}>
                  {pickedImages.length > 1
                    ? `AI 正在合并识别 ${pickedImages.length} 张照片并提取配方、参数、步骤与必拍打卡点...`
                    : 'AI 正在忠实提取配方、参数、步骤与必拍照片打卡点...'}
                </Text>
              </View>
            )}

            <View style={styles.actions}>
              <Pressable
                style={[styles.secondaryBtn, parsing && styles.disabled]}
                onPress={() => handleImport(false)}
                disabled={parsing}
              >
                <Ionicons name="bookmark-outline" size={16} color={colors.primaryDark} />
                <Text style={styles.secondaryBtnText}>
                  {detectedLossless ? '秒存入 SOP 库' : '解析并存入库'}
                </Text>
              </Pressable>
              <Pressable
                style={[styles.primaryBtn, parsing && styles.disabled]}
                onPress={() => handleImport(true)}
                disabled={parsing}
              >
                <Ionicons name="play-outline" size={16} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>
                  {detectedLossless ? '导入并立刻开做' : '解析并立刻开做'}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 24, 28, 0.58)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.sm,
  },
  headerMeta: {
    flex: 1,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.ink,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkSecondary,
    marginTop: 3,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: spacing.lg,
    gap: spacing.sm + 2,
    paddingBottom: spacing.xxl,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  photoBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  photoBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#C5E6E0',
    borderRadius: radii.md,
    paddingVertical: 11,
  },
  shareFastBtn: {
    backgroundColor: '#EEF2FF',
    borderColor: '#D6E0FA',
  },
  photoBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  detectedCard: {
    backgroundColor: colors.successSoft,
    borderWidth: 1,
    borderColor: colors.successBorder,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: 4,
  },
  detectedTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  detectedHeading: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.success,
  },
  detectedName: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.ink,
    marginTop: 2,
  },
  detectedMeta: {
    fontSize: 12,
    color: colors.inkSecondary,
  },
  detectedSharer: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  fileChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  fileChipText: {
    flex: 1,
    fontSize: 12,
    color: colors.inkSecondary,
    fontWeight: '600',
  },
  previewBox: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: spacing.sm + 2,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  previewCountText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  previewStrip: {
    gap: 8,
    paddingRight: 4,
  },
  previewItem: {
    position: 'relative',
    width: 66,
    height: 66,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#0F1A1D',
  },
  previewImg: {
    width: '100%',
    height: '100%',
  },
  pageBadge: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    backgroundColor: 'rgba(15, 26, 29, 0.78)',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  pageBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  removeImgBtn: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: 'rgba(15, 26, 29, 0.55)',
    borderRadius: 10,
  },
  textHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  clearLink: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.danger,
  },
  textScrollBox: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    minHeight: 96,
    maxHeight: 160,
  },
  textInput: {
    padding: spacing.md,
    minHeight: 94,
    fontSize: 13,
    lineHeight: 19,
    color: colors.ink,
    textAlignVertical: 'top',
  },
  busyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primarySoft,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  busyText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#C5E6E0',
    borderRadius: radii.md,
    paddingVertical: 13,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 13,
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  disabled: {
    opacity: 0.6,
  },
});
