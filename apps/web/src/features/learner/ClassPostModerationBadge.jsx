import Badge from '../../components/Badge.jsx';

export default function ClassPostModerationBadge({ post }) {
  if (post?.status !== 'open') return null;
  if (post.moderationStatus === 'pending') return <Badge tone="warning">Chờ kiểm duyệt</Badge>;
  if (post.moderationStatus === 'approved') return <Badge tone="success">Đã duyệt</Badge>;
  return null;
}
