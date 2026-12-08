import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import {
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

import { colors, radii, spacing } from '../theme/colors';
import { PersonalSop, SopRecipe } from '../types/lab';

interface CalculatorRecipeOption {
  id: string;
  sourceLabel: string;
  recipe: SopRecipe;
}

const BUILTIN_RECIPES: CalculatorRecipeOption[] = [
  {
    id: 'builtin_agarose_1',
    sourceLabel: '内置常用',
    recipe: {
      name: '1% 琼脂糖凝胶 (TAE)',
      baseVolume: '100 mL',
      ingredients: [
        { name: '琼脂糖 (Agarose)', amount: '1.0', unit: 'g', note: '微波加热完全融化' },
        { name: '1× TAE 缓冲液', amount: '100', unit: 'mL' },
        { name: '核酸染料 (10000×)', amount: '10', unit: 'μL', note: '凉至约55°C后加入' },
      ],
    },
  },
  {
    id: 'builtin_agarose_15',
    sourceLabel: '内置常用',
    recipe: {
      name: '1.5% 琼脂糖凝胶 (TAE)',
      baseVolume: '100 mL',
      ingredients: [
        { name: '琼脂糖 (Agarose)', amount: '1.5', unit: 'g', note: '适合分离小片段DNA' },
        { name: '1× TAE 缓冲液', amount: '100', unit: 'mL' },
        { name: '核酸染料 (10000×)', amount: '10', unit: 'μL', note: '凉至约55°C后加入' },
      ],
    },
  },
  {
    id: 'builtin_lb_liquid',
    sourceLabel: '内置常用',
    recipe: {
      name: 'LB 液体培养基',
      baseVolume: '1000 mL',
      ingredients: [
        { name: '胰蛋白胨 (Tryptone)', amount: '10', unit: 'g' },
        { name: '酵母提取物 (Yeast Extract)', amount: '5', unit: 'g' },
        { name: '氯化钠 (NaCl)', amount: '10', unit: 'g' },
        { name: 'ddH2O（定容至）', amount: '1000', unit: 'mL', note: '121°C 高压灭菌20min' },
      ],
    },
  },
  {
    id: 'builtin_lb_agar',
    sourceLabel: '内置常用',
    recipe: {
      name: 'LB 固体琼脂平板培养基',
      baseVolume: '1000 mL',
      ingredients: [
        { name: '胰蛋白胨 (Tryptone)', amount: '10', unit: 'g' },
        { name: '酵母提取物 (Yeast Extract)', amount: '5', unit: 'g' },
        { name: '氯化钠 (NaCl)', amount: '10', unit: 'g' },
        { name: '琼脂粉 (Agar)', amount: '15', unit: 'g' },
        { name: 'ddH2O（定容至）', amount: '1000', unit: 'mL', note: '灭菌后凉至55°C加抗性倒板' },
      ],
    },
  },
  {
    id: 'builtin_sds_buffer',
    sourceLabel: '内置常用',
    recipe: {
      name: '1× SDS-PAGE 电泳液 (由10×配制)',
      baseVolume: '1000 mL',
      ingredients: [
        { name: '10× Tris-Glycine-SDS 母液', amount: '100', unit: 'mL' },
        { name: 'ddH2O', amount: '900', unit: 'mL' },
      ],
    },
  },
  {
    id: 'builtin_pbs',
    sourceLabel: '内置常用',
    recipe: {
      name: '1× PBS 缓冲液 (由10×配制)',
      baseVolume: '1000 mL',
      ingredients: [
        { name: '10× PBS 母液', amount: '100', unit: 'mL' },
        { name: 'ddH2O', amount: '900', unit: 'mL' },
      ],
    },
  },
];

type VolumeUnit = 'mL' | 'L' | 'μL';
type ConcUnit = 'M' | 'mM' | 'μM' | 'mg/mL' | 'μg/mL' | '×' | '%';

interface DilutionPreset {
  label: string;
  reagent: string;
  c1: string;
  c1Unit: ConcUnit;
  c2: string;
  c2Unit: ConcUnit;
  v2: string;
  v2Unit: VolumeUnit;
}

const DILUTION_PRESETS: DilutionPreset[] = [
  {
    label: '氨苄青霉素 (100mg/mL → 100μg/mL)',
    reagent: 'Ampicillin 氨苄青霉素',
    c1: '100',
    c1Unit: 'mg/mL',
    c2: '100',
    c2Unit: 'μg/mL',
    v2: '200',
    v2Unit: 'mL',
  },
  {
    label: 'IPTG 诱导 (1M → 0.5mM)',
    reagent: 'IPTG 诱导剂',
    c1: '1',
    c1Unit: 'M',
    c2: '0.5',
    c2Unit: 'mM',
    v2: '500',
    v2Unit: 'mL',
  },
  {
    label: 'TAE 缓冲液 (50× → 1×)',
    reagent: '50× TAE 母液',
    c1: '50',
    c1Unit: '×',
    c2: '1',
    c2Unit: '×',
    v2: '1000',
    v2Unit: 'mL',
  },
];

function parseVolumeToMl(text: string): number | null {
  const m = text.trim().match(/(\d+(?:\.\d+)?)\s*(mL|ml|L|l|μL|uL|ul)?/i);
  if (!m) return null;
  const val = Number.parseFloat(m[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const unit = (m[2] || 'mL').toLowerCase();
  if (unit === 'l') return val * 1000;
  if (unit === 'μl' || unit === 'ul') return val / 1000;
  return val;
}

function toMl(val: number, unit: VolumeUnit): number {
  if (unit === 'L') return val * 1000;
  if (unit === 'μL') return val / 1000;
  return val;
}

function smartFormatNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n === 0) return '0';
  if (Math.abs(n) >= 100) return String(Math.round(n * 10) / 10);
  if (Math.abs(n) >= 1) return String(Math.round(n * 100) / 100);
  if (Math.abs(n) >= 0.01) return String(Math.round(n * 1000) / 1000);
  return n.toPrecision(3);
}

function formatScaledIngredient(
  amountText: string,
  unit: string,
  ratio: number
): string {
  const num = Number.parseFloat(amountText);
  if (!Number.isFinite(num)) {
    return `${amountText} ${unit}`.trim();
  }
  const scaled = num * ratio;
  const uLower = unit.trim().toLowerCase();

  if (uLower === 'g' && scaled > 0 && scaled < 0.05) {
    return `${smartFormatNum(scaled * 1000)} mg (${smartFormatNum(scaled)} g)`;
  }
  if (uLower === 'ml' && scaled > 0 && scaled < 1) {
    return `${smartFormatNum(scaled * 1000)} μL (${smartFormatNum(scaled)} mL)`;
  }
  if ((uLower === 'μl' || uLower === 'ul') && scaled >= 1000) {
    return `${smartFormatNum(scaled / 1000)} mL (${smartFormatNum(scaled)} μL)`;
  }
  return `${smartFormatNum(scaled)} ${unit}`.trim();
}

function formatSmartVolumeFromMl(ml: number): string {
  if (ml >= 1000) {
    return `${smartFormatNum(ml / 1000)} L (${smartFormatNum(ml)} mL)`;
  }
  if (ml < 1) {
    return `${smartFormatNum(ml * 1000)} μL`;
  }
  return `${smartFormatNum(ml)} mL`;
}

function concentrationToBase(
  val: number,
  unit: ConcUnit
): { family: 'molar' | 'mass' | 'fold' | 'percent'; baseVal: number } {
  switch (unit) {
    case 'M':
      return { family: 'molar', baseVal: val * 1_000_000 }; // in μM
    case 'mM':
      return { family: 'molar', baseVal: val * 1_000 };
    case 'μM':
      return { family: 'molar', baseVal: val };
    case 'mg/mL':
      return { family: 'mass', baseVal: val * 1_000 }; // in μg/mL
    case 'μg/mL':
      return { family: 'mass', baseVal: val };
    case '×':
      return { family: 'fold', baseVal: val };
    case '%':
      return { family: 'percent', baseVal: val };
  }
}

interface RecipeCalculatorModalProps {
  visible: boolean;
  sops: PersonalSop[];
  initialRecipe?: SopRecipe | null;
  canSyncToExperiment?: boolean;
  onSyncToExperiment?: (summaryText: string) => void;
  onClose: () => void;
}

const CONC_UNITS: ConcUnit[] = ['M', 'mM', 'μM', 'mg/mL', 'μg/mL', '×', '%'];
const VOL_UNITS: VolumeUnit[] = ['μL', 'mL', 'L'];
const QUICK_VOLUMES = ['50', '100', '250', '500', '1000'];

export function RecipeCalculatorModal({
  visible,
  sops,
  initialRecipe,
  canSyncToExperiment = false,
  onSyncToExperiment,
  onClose,
}: RecipeCalculatorModalProps) {
  const [tab, setTab] = useState<'recipe' | 'dilution'>('recipe');

  // Merge user's SOP recipes first, then built-in wet-lab recipes
  const recipeOptions = useMemo<CalculatorRecipeOption[]>(() => {
    const fromSops: CalculatorRecipeOption[] = [];
    sops.forEach((sop) => {
      sop.recipes.forEach((rec, idx) => {
        fromSops.push({
          id: `sop_${sop.id}_${idx}`,
          sourceLabel: `SOP: ${sop.name.slice(0, 10)}`,
          recipe: rec,
        });
      });
    });
    return [...fromSops, ...BUILTIN_RECIPES];
  }, [sops]);

  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(
    recipeOptions[0]?.id ?? 'builtin_agarose_1'
  );
  const [targetVolText, setTargetVolText] = useState('50');
  const [targetVolUnit, setTargetVolUnit] = useState<VolumeUnit>('mL');

  // Dilution C1V1 = C2V2 state
  const [reagentName, setReagentName] = useState('Ampicillin 氨苄青霉素');
  const [c1Text, setC1Text] = useState('100');
  const [c1Unit, setC1Unit] = useState<ConcUnit>('mg/mL');
  const [c2Text, setC2Text] = useState('100');
  const [c2Unit, setC2Unit] = useState<ConcUnit>('μg/mL');
  const [v2Text, setV2Text] = useState('200');
  const [v2Unit, setV2Unit] = useState<VolumeUnit>('mL');

  useEffect(() => {
    if (!visible) return;
    if (initialRecipe) {
      const found = recipeOptions.find(
        (opt) =>
          opt.recipe.name === initialRecipe.name &&
          opt.recipe.baseVolume === initialRecipe.baseVolume
      );
      if (found) {
        setSelectedRecipeId(found.id);
        setTab('recipe');
      }
    } else if (!recipeOptions.some((o) => o.id === selectedRecipeId)) {
      setSelectedRecipeId(recipeOptions[0]?.id ?? 'builtin_agarose_1');
    }
  }, [visible, initialRecipe, recipeOptions]);

  const activeOption = useMemo(
    () =>
      recipeOptions.find((o) => o.id === selectedRecipeId) ?? recipeOptions[0],
    [recipeOptions, selectedRecipeId]
  );

  // Recipe scaling calculation
  const recipeCalc = useMemo(() => {
    if (!activeOption) return null;
    const baseMl = parseVolumeToMl(activeOption.recipe.baseVolume);
    const targetNum = Number.parseFloat(targetVolText);
    if (!baseMl || !Number.isFinite(targetNum) || targetNum <= 0) {
      return null;
    }
    const targetMl = toMl(targetNum, targetVolUnit);
    const ratio = targetMl / baseMl;
    const scaledItems = activeOption.recipe.ingredients.map((ing) => ({
      name: ing.name,
      note: ing.note,
      baseDisplay: `${ing.amount} ${ing.unit}`.trim(),
      scaledDisplay: formatScaledIngredient(ing.amount, ing.unit, ratio),
    }));
    const syncText = `【配液换算】${activeOption.recipe.name}（目标 ${targetNum} ${targetVolUnit}，基准 ${activeOption.recipe.baseVolume} × ${smartFormatNum(ratio)}）：${scaledItems.map((i) => `${i.name} ${i.scaledDisplay}`).join('；')}`;

    return {
      ratio,
      scaledItems,
      syncText,
    };
  }, [activeOption, targetVolText, targetVolUnit]);

  // C1V1 = C2V2 dilution calculation
  const dilutionCalc = useMemo(() => {
    const c1 = Number.parseFloat(c1Text);
    const c2 = Number.parseFloat(c2Text);
    const v2 = Number.parseFloat(v2Text);
    if (
      !Number.isFinite(c1) ||
      !Number.isFinite(c2) ||
      !Number.isFinite(v2) ||
      c1 <= 0 ||
      c2 <= 0 ||
      v2 <= 0
    ) {
      return { error: '请输入大于 0 的浓度与体积数值。' };
    }

    const b1 = concentrationToBase(c1, c1Unit);
    const b2 = concentrationToBase(c2, c2Unit);
    if (b1.family !== b2.family) {
      return {
        error: `单位类型不一致（${c1Unit} 与 ${c2Unit} 不能直接换算），请统一为同类型浓度单位（如 M/mM/μM 或 mg/mL 与 μg/mL）。`,
      };
    }
    if (b2.baseVal > b1.baseVal) {
      return {
        error: '目标浓度 C₂ 大于母液浓度 C₁，无法通过稀释得到，请检查数值或单位！',
      };
    }

    const v2Ml = toMl(v2, v2Unit);
    const v1Ml = (b2.baseVal * v2Ml) / b1.baseVal;
    const solventMl = Math.max(0, v2Ml - v1Ml);
    const fold = b1.baseVal / b2.baseVal;

    const v1Display = formatSmartVolumeFromMl(v1Ml);
    const solventDisplay = formatSmartVolumeFromMl(solventMl);
    const namePrefix = reagentName.trim() ? `${reagentName.trim()} ` : '';
    const syncText = `【稀释配液】${namePrefix}由 ${c1} ${c1Unit} 稀释至 ${c2} ${c2Unit}（总体积 ${v2} ${v2Unit}，稀释 ${smartFormatNum(fold)} 倍）：取母液 ${v1Display} + 补加溶剂 ${solventDisplay}`;

    return {
      v1Display,
      solventDisplay,
      fold,
      syncText,
    };
  }, [reagentName, c1Text, c1Unit, c2Text, c2Unit, v2Text, v2Unit]);

  const handleSync = (text: string) => {
    if (onSyncToExperiment) {
      onSyncToExperiment(text);
      onClose();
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
            <View>
              <Text style={styles.title}>配液与稀释计算器</Text>
              <Text style={styles.subtitle}>
                自动联动已沉淀 SOP 配方按体积缩放，或用 C₁V₁=C₂V₂ 精准稀释
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={20} color={colors.ink} />
            </Pressable>
          </View>

          {/* Mode Tabs */}
          <View style={styles.tabWrap}>
            <Pressable
              style={[styles.tabBtn, tab === 'recipe' && styles.tabBtnActive]}
              onPress={() => setTab('recipe')}
            >
              <Ionicons
                name="beaker-outline"
                size={15}
                color={tab === 'recipe' ? colors.primaryDark : colors.inkSecondary}
              />
              <Text
                style={[
                  styles.tabText,
                  tab === 'recipe' && styles.tabTextActive,
                ]}
              >
                培养基/配方换算
              </Text>
            </Pressable>
            <Pressable
              style={[styles.tabBtn, tab === 'dilution' && styles.tabBtnActive]}
              onPress={() => setTab('dilution')}
            >
              <Ionicons
                name="flask-outline"
                size={15}
                color={tab === 'dilution' ? colors.primaryDark : colors.inkSecondary}
              />
              <Text
                style={[
                  styles.tabText,
                  tab === 'dilution' && styles.tabTextActive,
                ]}
              >
                溶液稀释 (C₁V₁=C₂V₂)
              </Text>
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
          >
            {tab === 'recipe' ? (
              <>
                <Text style={styles.label}>1. 选择配方（优先展示你的个人 SOP 配方）</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipRow}
                >
                  {recipeOptions.map((opt) => {
                    const active = opt.id === activeOption?.id;
                    return (
                      <Pressable
                        key={opt.id}
                        style={[
                          styles.recipeChip,
                          active && styles.recipeChipActive,
                        ]}
                        onPress={() => setSelectedRecipeId(opt.id)}
                      >
                        <Text style={styles.recipeChipSource}>
                          {opt.sourceLabel}
                        </Text>
                        <Text
                          style={[
                            styles.recipeChipName,
                            active && styles.recipeChipNameActive,
                          ]}
                        >
                          {opt.recipe.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <Text style={styles.label}>
                  2. 你今天打算配多少总体积？（当前基准：{activeOption?.recipe.baseVolume}）
                </Text>
                <View style={styles.volInputRow}>
                  <TextInput
                    style={styles.numInput}
                    value={targetVolText}
                    onChangeText={setTargetVolText}
                    keyboardType="decimal-pad"
                    placeholder="例如 50"
                    placeholderTextColor={colors.inkMuted}
                  />
                  <View style={styles.unitGroup}>
                    {VOL_UNITS.map((u) => (
                      <Pressable
                        key={u}
                        style={[
                          styles.unitBtn,
                          targetVolUnit === u && styles.unitBtnActive,
                        ]}
                        onPress={() => setTargetVolUnit(u)}
                      >
                        <Text
                          style={[
                            styles.unitText,
                            targetVolUnit === u && styles.unitTextActive,
                          ]}
                        >
                          {u}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                <View style={styles.quickVolRow}>
                  {QUICK_VOLUMES.map((v) => (
                    <Pressable
                      key={v}
                      style={[
                        styles.quickVolChip,
                        targetVolText === v &&
                          targetVolUnit === 'mL' &&
                          styles.quickVolChipActive,
                      ]}
                      onPress={() => {
                        setTargetVolText(v);
                        setTargetVolUnit('mL');
                      }}
                    >
                      <Text style={styles.quickVolText}>{v} mL</Text>
                    </Pressable>
                  ))}
                </View>

                {recipeCalc ? (
                  <View style={styles.resultCard}>
                    <View style={styles.resultHeader}>
                      <Text style={styles.resultTitle}>
                        {activeOption?.recipe.name}
                      </Text>
                      <View style={styles.ratioPill}>
                        <Text style={styles.ratioText}>
                          缩放 × {smartFormatNum(recipeCalc.ratio)}
                        </Text>
                      </View>
                    </View>

                    {recipeCalc.scaledItems.map((item, idx) => (
                      <View key={`sc_${idx}`} style={styles.resultRow}>
                        <View style={styles.resultRowLeft}>
                          <Text style={styles.ingName}>{item.name}</Text>
                          {item.note ? (
                            <Text style={styles.ingNote}>{item.note}</Text>
                          ) : null}
                        </View>
                        <View style={styles.resultRowRight}>
                          <Text style={styles.ingScaled}>{item.scaledDisplay}</Text>
                          <Text style={styles.ingBase}>
                            原 {item.baseDisplay}
                          </Text>
                        </View>
                      </View>
                    ))}

                    {canSyncToExperiment && onSyncToExperiment && (
                      <Pressable
                        style={styles.syncBtn}
                        onPress={() => handleSync(recipeCalc.syncText)}
                      >
                        <Ionicons
                          name="checkmark-done-outline"
                          size={16}
                          color="#FFFFFF"
                        />
                        <Text style={styles.syncBtnText}>
                          一键写入当前步骤实验记录
                        </Text>
                      </Pressable>
                    )}
                  </View>
                ) : (
                  <Text style={styles.errorText}>
                    请输入有效的目标体积数值以自动计算。
                  </Text>
                )}
              </>
            ) : (
              <>
                <Text style={styles.label}>常用稀释快捷模板</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipRow}
                >
                  {DILUTION_PRESETS.map((p) => (
                    <Pressable
                      key={p.label}
                      style={styles.presetChip}
                      onPress={() => {
                        setReagentName(p.reagent);
                        setC1Text(p.c1);
                        setC1Unit(p.c1Unit);
                        setC2Text(p.c2);
                        setC2Unit(p.c2Unit);
                        setV2Text(p.v2);
                        setV2Unit(p.v2Unit);
                      }}
                    >
                      <Text style={styles.presetChipText}>{p.label}</Text>
                    </Pressable>
                  ))}
                </ScrollView>

                <Text style={styles.label}>试剂名称（选填，便于写入记录）</Text>
                <TextInput
                  style={styles.fullInput}
                  value={reagentName}
                  onChangeText={setReagentName}
                  placeholder="例如：IPTG / Ampicillin / 50× TAE"
                  placeholderTextColor={colors.inkMuted}
                />

                <Text style={styles.label}>母液浓度 C₁</Text>
                <View style={styles.volInputRow}>
                  <TextInput
                    style={styles.numInput}
                    value={c1Text}
                    onChangeText={setC1Text}
                    keyboardType="decimal-pad"
                  />
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.unitGroup}
                  >
                    {CONC_UNITS.map((u) => (
                      <Pressable
                        key={`c1_${u}`}
                        style={[
                          styles.unitBtn,
                          c1Unit === u && styles.unitBtnActive,
                        ]}
                        onPress={() => setC1Unit(u)}
                      >
                        <Text
                          style={[
                            styles.unitText,
                            c1Unit === u && styles.unitTextActive,
                          ]}
                        >
                          {u}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>

                <Text style={styles.label}>目标浓度 C₂</Text>
                <View style={styles.volInputRow}>
                  <TextInput
                    style={styles.numInput}
                    value={c2Text}
                    onChangeText={setC2Text}
                    keyboardType="decimal-pad"
                  />
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.unitGroup}
                  >
                    {CONC_UNITS.map((u) => (
                      <Pressable
                        key={`c2_${u}`}
                        style={[
                          styles.unitBtn,
                          c2Unit === u && styles.unitBtnActive,
                        ]}
                        onPress={() => setC2Unit(u)}
                      >
                        <Text
                          style={[
                            styles.unitText,
                            c2Unit === u && styles.unitTextActive,
                          ]}
                        >
                          {u}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>

                <Text style={styles.label}>目标总体积 V₂</Text>
                <View style={styles.volInputRow}>
                  <TextInput
                    style={styles.numInput}
                    value={v2Text}
                    onChangeText={setV2Text}
                    keyboardType="decimal-pad"
                  />
                  <View style={styles.unitGroup}>
                    {VOL_UNITS.map((u) => (
                      <Pressable
                        key={`v2_${u}`}
                        style={[
                          styles.unitBtn,
                          v2Unit === u && styles.unitBtnActive,
                        ]}
                        onPress={() => setV2Unit(u)}
                      >
                        <Text
                          style={[
                            styles.unitText,
                            v2Unit === u && styles.unitTextActive,
                          ]}
                        >
                          {u}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                {'error' in dilutionCalc && dilutionCalc.error ? (
                  <View style={styles.errBox}>
                    <Ionicons name="alert-circle" size={16} color={colors.danger} />
                    <Text style={styles.errorText}>{dilutionCalc.error}</Text>
                  </View>
                ) : (
                  <View style={styles.resultCard}>
                    <View style={styles.resultHeader}>
                      <Text style={styles.resultTitle}>精确配液结果</Text>
                      <View style={styles.ratioPill}>
                        <Text style={styles.ratioText}>
                          稀释 {smartFormatNum(dilutionCalc.fold ?? 1)}×
                        </Text>
                      </View>
                    </View>

                    <View style={styles.diluteMetricRow}>
                      <View style={styles.diluteMetricBox}>
                        <Text style={styles.diluteMetricLabel}>需取母液 V₁</Text>
                        <Text style={styles.diluteMetricVal}>
                          {dilutionCalc.v1Display}
                        </Text>
                      </View>
                      <View style={styles.diluteMetricBox}>
                        <Text style={styles.diluteMetricLabel}>补加溶剂体积</Text>
                        <Text style={styles.diluteMetricVal}>
                          {dilutionCalc.solventDisplay}
                        </Text>
                      </View>
                    </View>

                    {canSyncToExperiment &&
                      onSyncToExperiment &&
                      dilutionCalc.syncText && (
                        <Pressable
                          style={styles.syncBtn}
                          onPress={() => handleSync(dilutionCalc.syncText!)}
                        >
                          <Ionicons
                            name="checkmark-done-outline"
                            size={16}
                            color="#FFFFFF"
                          />
                          <Text style={styles.syncBtnText}>
                            一键写入当前步骤实验记录
                          </Text>
                        </Pressable>
                      )}
                  </View>
                )}
              </>
            )}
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
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 8,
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
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabWrap: {
    flexDirection: 'row',
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radii.md,
    padding: 3,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: radii.sm,
  },
  tabBtnActive: {
    backgroundColor: colors.surface,
  },
  tabText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  tabTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  body: {
    padding: spacing.lg,
    gap: spacing.sm + 2,
    paddingBottom: spacing.xxl,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
    marginTop: 2,
  },
  chipRow: {
    gap: 8,
    paddingVertical: 2,
  },
  recipeChip: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: 11,
    paddingVertical: 8,
    minWidth: 132,
    gap: 2,
  },
  recipeChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  recipeChipSource: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.inkMuted,
  },
  recipeChipName: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  recipeChipNameActive: {
    color: colors.primaryDark,
  },
  presetChip: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radii.pill,
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  fullInput: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.ink,
  },
  volInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  numInput: {
    width: 108,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  unitGroup: {
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
  },
  unitBtn: {
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  unitBtnActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  unitText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  unitTextActive: {
    color: colors.primaryDark,
  },
  quickVolRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  quickVolChip: {
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  quickVolChipActive: {
    backgroundColor: colors.primarySoft,
  },
  quickVolText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  resultCard: {
    marginTop: 4,
    backgroundColor: colors.bg,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#C5E6E0',
    gap: spacing.sm,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: spacing.sm,
  },
  resultTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: colors.ink,
  },
  ratioPill: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
  },
  ratioText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#E8EFECE0',
  },
  resultRowLeft: {
    flex: 1,
  },
  ingName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  ingNote: {
    fontSize: 11,
    color: colors.inkMuted,
  },
  resultRowRight: {
    alignItems: 'flex-end',
  },
  ingScaled: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  ingBase: {
    fontSize: 11,
    color: colors.inkMuted,
  },
  diluteMetricRow: {
    flexDirection: 'row',
    gap: 8,
  },
  diluteMetricBox: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  diluteMetricLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  diluteMetricVal: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  errBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.dangerSoft,
    padding: spacing.md,
    borderRadius: radii.md,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    color: colors.danger,
    fontWeight: '600',
  },
  syncBtn: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: radii.md,
  },
  syncBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
