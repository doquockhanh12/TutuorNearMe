import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  findSchoolById,
  getSchoolTreeByGroups,
} from '../../shared/webSsotBridge';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';
import { LucianBottomSheet } from '../lucian/LucianBottomSheet';
import { CoralBadge, CoralButton, CoralInput } from './CoralControls';
import { LineIcon } from './LineIcon';

/**
 * Searchable School Tree Picker bound directly to Web's SCHOOL_CATALOG_NODES SSOT.
 * Supports single selection (Student, University Lecturer, K12 Learner) or multi-school selection (Active School Teacher).
 */
export function SchoolTreePicker({
  label = 'Chọn trường từ danh mục hệ thống',
  allowedGroups = null,
  multiple = false,
  value = '',
  values = [],
  onChange,
  error,
  required = true,
}) {
  const { colors } = useAppTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selectedIds = useMemo(
    () => (multiple ? (Array.isArray(values) ? values : []) : value ? [value] : []),
    [multiple, value, values],
  );

  const selectedNodes = useMemo(
    () => selectedIds.map((id) => findSchoolById(id)).filter(Boolean),
    [selectedIds],
  );

  const treeGroups = useMemo(
    () => getSchoolTreeByGroups(allowedGroups, query),
    [allowedGroups, query],
  );

  const toggleNode = (nodeId) => {
    if (multiple) {
      const exists = selectedIds.includes(nodeId);
      const next = exists ? selectedIds.filter((id) => id !== nodeId) : [...selectedIds, nodeId];
      onChange?.(next);
    } else {
      onChange?.(nodeId);
      setOpen(false);
    }
  };

  return (
    <View style={styles.root}>
      {label ? (
        <Text style={[typography.caption, styles.label, { color: colors.inkSecondary }]}>
          {label}
          {required ? <Text style={{ color: colors.brand }}> *</Text> : null}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.trigger,
          {
            backgroundColor: colors.surface,
            borderColor: error ? colors.danger : selectedNodes.length ? colors.brand : colors.borderStrong,
            opacity: pressed ? 0.88 : 1,
          },
        ]}
      >
        <View style={styles.triggerText}>
          {selectedNodes.length > 0 ? (
            <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
              {selectedNodes.map((n) => n.schoolName).join('; ')}
            </Text>
          ) : (
            <Text style={[typography.body, { color: colors.inkMuted }]}>
              Chạm để tìm và chọn cơ sở giáo dục...
            </Text>
          )}
        </View>
        <LineIcon name="chevron-down" size={18} color={colors.inkSecondary} />
      </Pressable>

      {selectedNodes.length > 0 ? (
        <View style={styles.chipsWrap}>
          {selectedNodes.map((node) => (
            <CoralBadge
              key={node.schoolId}
              tone="coral"
              label={`${node.schoolName} · ${node.administrativeArea}`}
            />
          ))}
        </View>
      ) : null}

      {error ? <Text style={[typography.meta, { color: colors.danger }]}>{error}</Text> : null}

      <LucianBottomSheet
        visible={open}
        onClose={() => setOpen(false)}
        title="Danh mục trường học chuẩn"
        subtitle={
          multiple
            ? 'Có thể chọn một hoặc nhiều trường đang công tác'
            : 'Chọn 1 cơ sở giáo dục đang hoạt động'
        }
        footer={
          multiple ? (
            <CoralButton label={`Xong (${selectedNodes.length} trường)`} onPress={() => setOpen(false)} />
          ) : null
        }
      >
        <CoralInput
          value={query}
          onChangeText={setQuery}
          placeholder="Tìm tên trường, quận/huyện hoặc tỉnh thành..."
        />

        <ScrollView style={styles.treeScroll} nestedScrollEnabled>
          {treeGroups.length === 0 ? (
            <Text style={[typography.caption, { color: colors.inkMuted, textAlign: 'center', padding: 16 }]}>
              Không tìm thấy trường phù hợp trong danh mục.
            </Text>
          ) : (
            treeGroups.map((group) => {
              const items = group.items || group.schools || [];
              return (
                <View key={group.id} style={styles.groupBlock}>
                  <Text style={[typography.meta, { color: colors.brandText, paddingVertical: 6 }]}>
                    {group.label} ({items.length})
                  </Text>
                  <View style={styles.nodesList}>
                    {items.map((node) => {
                    const active = selectedIds.includes(node.schoolId);
                    return (
                      <Pressable
                        key={node.schoolId}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: active }}
                        onPress={() => toggleNode(node.schoolId)}
                        style={({ pressed }) => [
                          styles.nodeRow,
                          {
                            backgroundColor: active ? colors.brandTint : colors.surfaceSubtle,
                            borderColor: active ? colors.brand : colors.border,
                            opacity: pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        <View style={styles.nodeInfo}>
                          <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                            {node.schoolName}
                          </Text>
                          <Text style={[typography.meta, { color: colors.inkMuted }]}>
                            {node.schoolType} · {node.administrativeArea}
                          </Text>
                        </View>
                        {active ? (
                          <LineIcon name="check-circle" size={18} color={colors.brand} />
                        ) : null}
                      </Pressable>
                    );
                  })}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </LucianBottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: 6,
  },
  label: {
    fontWeight: '700',
  },
  trigger: {
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1.5,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  triggerText: {
    flex: 1,
    minWidth: 0,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  treeScroll: {
    maxHeight: 340,
  },
  groupBlock: {
    marginBottom: spacing.sm,
  },
  nodesList: {
    gap: 6,
  },
  nodeRow: {
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  nodeInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
});
