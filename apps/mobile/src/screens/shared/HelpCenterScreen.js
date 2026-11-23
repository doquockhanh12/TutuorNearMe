import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../components/ui/AppIcon';
import {
  AppInput,
  BadgePill,
  ScreenShell,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const FAQ_ITEMS = [
  {
    id: 'faq-1',
    tag: 'Khóa 4 tuần & Học phí',
    q: 'Học phí lớp học được tính và cố định như thế nào?',
    a: 'Người tạo lớp (gia sư khi mở gói sẵn, hoặc học viên/phụ huynh khi đăng tin tìm lớp) ấn định mức học phí mỗi buổi. Khi nhận lớp 4 tuần, mức học phí này được giữ nguyên cố định suốt khóa và bảo vệ qua Ví ký quỹ.',
  },
  {
    id: 'faq-2',
    tag: 'Ví & Ký quỹ',
    q: 'Phí nền tảng 10% và chính sách hoàn hủy hoạt động ra sao?',
    a: 'Học viên thanh toán ký quỹ được bảo vệ an toàn đến khi hoàn thành từng buổi học. Khi buổi dạy hoàn tất, gia sư nhận 90% học phí (hoặc theo bậc Uy tín) vào Ví rút tiền. Nếu hủy trước 24h sẽ được hoàn tiền theo quy định minh bạch.',
  },
  {
    id: 'faq-3',
    tag: 'Lịch học 06:00–24:00',
    q: 'Vì sao lịch dạy của Gia sư chỉ cho phép xem trên Thời khóa biểu?',
    a: 'Để tránh trùng giờ dạy thực tế, khung giờ được liên kết trực tiếp với từng gói mở lớp 4 tuần. Khi muốn thay đổi khung giờ mở nhận học viên mới, gia sư chỉnh sửa trực tiếp trong mục Quản lý gói mở lớp.',
  },
  {
    id: 'faq-4',
    tag: 'Định danh eKYC',
    q: 'Quy trình eKYC 5 bước trên điện thoại có tự bật tích xanh ngay không?',
    a: 'Ứng dụng thu thập ảnh CCCD mặt trước/sau, dữ liệu chip NFC và sinh trắc khuôn mặt theo chuẩn bảo mật, sau đó gửi lên máy chủ thẩm định độc lập. Trạng thái "Đã xác thực" chỉ hiển thị sau khi máy chủ xác nhận thành công.',
  },
  {
    id: 'faq-5',
    tag: 'An toàn & SOS',
    q: 'Nút SOS khẩn cấp hoạt động như thế nào?',
    a: 'Bạn cần nhấn giữ nút SOS trong 3 giây liên tục (có rung phản hồi) để tránh bấm nhầm. Ngoài ra bạn có thể chia sẻ nhanh thông tin chuyến đi dạy/học cho người thân trước mỗi buổi học.',
  },
];

export default function HelpCenterScreen({ goBack }) {
  const { colors } = useAppTheme();
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState('faq-1');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return FAQ_ITEMS;
    return FAQ_ITEMS.filter(
      (item) =>
        item.q.toLowerCase().includes(q) ||
        item.a.toLowerCase().includes(q) ||
        item.tag.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="Trung tâm Trợ giúp"
          subtitle="Hướng dẫn sử dụng & Chính sách"
          onBack={goBack}
        />
      }
    >
      <AppInput
        value={query}
        onChangeText={setQuery}
        placeholder="Tìm câu hỏi về ký quỹ, học thử, eKYC, SOS..."
      />

      <View style={styles.listGap}>
        {filtered.map((item) => {
          const isOpen = openId === item.id;
          return (
            <SurfaceCard key={item.id} accentRule={isOpen}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
                onPress={() => setOpenId((prev) => (prev === item.id ? null : item.id))}
                style={styles.headBtn}
              >
                <View style={styles.headTextCol}>
                  <BadgePill label={item.tag} tone={isOpen ? 'accent' : 'neutral'} />
                  <Text style={[typography.cardTitle, { color: colors.inkPrimary, marginTop: 4 }]}>
                    {item.q}
                  </Text>
                </View>
                <AppIcon
                  name={isOpen ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color={colors.inkSecondary}
                />
              </Pressable>
              {isOpen ? (
                <Text style={[typography.body, { color: colors.inkSecondary }]}>{item.a}</Text>
              ) : null}
            </SurfaceCard>
          );
        })}
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  listGap: {
    gap: spacing.md,
  },
  headBtn: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headTextCol: {
    flex: 1,
    minWidth: 0,
  },
});
