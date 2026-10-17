import { Injectable } from '@nestjs/common';
import { AdminDataService } from '../admin-data.service.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';

@Injectable()
export class AdminDashboardService {
  constructor(private readonly data: AdminDataService) {}
  overview(actor: AuthPrincipal) {
    return this.data.run(actor, async tx => {
      const [counts] = await tx.$queryRaw<Array<Record<string, number>>>`
        SELECT (SELECT count(*)::int FROM public.users WHERE role='learner') AS learners,
          (SELECT count(*)::int FROM public.users WHERE role='tutor') AS tutors,
          (SELECT count(*)::int FROM public.users WHERE role IN ('learner','tutor') AND status='active') AS active,
          (SELECT count(*)::int FROM public.users WHERE role IN ('learner','tutor') AND status='suspended') AS suspended,
          (SELECT count(*)::int FROM public.tutor_profiles WHERE moderation_status='pending') AS pending_tutors,
          (SELECT count(*)::int FROM public.user_identity_documents WHERE verification_status='pending') AS pending_identity,
          (SELECT count(*)::int FROM public.issues WHERE status IN ('new','in_progress')) AS open_reports,
          (SELECT count(*)::int FROM public.tutoring_requests) AS requests,
          (SELECT count(*)::int FROM public.class_posts) AS classes,
          (SELECT count(*)::int FROM public.lessons) AS lessons`;
      const months = await tx.$queryRaw<Array<{month:string;learners:number;tutors:number}>>`
        WITH months AS (SELECT generate_series(date_trunc('month',now() AT TIME ZONE 'UTC')-interval '5 months',date_trunc('month',now() AT TIME ZONE 'UTC'),interval '1 month') AS starts_at)
        SELECT to_char(m.starts_at,'YYYY-MM') AS month,
          count(u.id) FILTER (WHERE u.role='learner')::int AS learners,
          count(u.id) FILTER (WHERE u.role='tutor')::int AS tutors
        FROM months m LEFT JOIN public.users u ON u.created_at>=m.starts_at AT TIME ZONE 'UTC' AND u.created_at<(m.starts_at+interval '1 month') AT TIME ZONE 'UTC'
        GROUP BY m.starts_at ORDER BY m.starts_at`;
      return { counts, months, source:'database', timezone:'UTC' };
    });
  }
}
