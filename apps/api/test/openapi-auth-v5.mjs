const ref = name => ({ $ref: `#/components/schemas/${name}` });
const uuid = { type: 'string', format: 'uuid' };
const role = { type: 'string', enum: ['learner', 'tutor', 'admin', 'super_admin'] };
const customerRole = { type: 'string', enum: ['learner', 'tutor'] };
const loginMethod = { type: 'string', enum: ['email_password', 'phone_password', 'google', 'facebook'] };
const accessScope = { type: 'string', enum: ['business', 'limited', 'onboarding'] };
const timestamp = { type: 'string', format: 'date-time' };
const optionalTimestamp = { ...timestamp, nullable: true };
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });

/** Override the legacy Supabase-session contracts after the shared response catalogue is applied. */
export function addAuthV5Contracts(document) {
  const schemas = document.components.schemas;
  document.components.securitySchemes ??= {};
  for (const [name, header] of [['smsHookId','webhook-id'],['smsHookTimestamp','webhook-timestamp'],['smsHookSignature','webhook-signature']])
    document.components.securitySchemes[name] = { type: 'apiKey', in: 'header', name: header };
  Object.assign(schemas, {
    AuthV5Context: object({ accountId: uuid, context: uuid }),
    AuthV5User: object({ id: uuid, role }),
    AuthV5BrowserSession: object({ state: { const: 'authenticated' }, user: ref('AuthV5User'), context: ref('AuthV5Context'), accessScope, csrfToken: { type: 'string' } }, ['state', 'user', 'context', 'csrfToken']),
    AuthV5NativeSession: object({ state: { const: 'authenticated' }, user: ref('AuthV5User'), context: ref('AuthV5Context'),
      accessScope, tokens: object({ accessToken: { type: 'string' }, refreshToken: { type: 'string' }, expiresIn: { type: 'integer', minimum: 1 } }) }, ['state', 'user', 'context', 'tokens']),
    AuthV5Me: object({ user: ref('AuthV5User'), context: ref('AuthV5Context'), accessScope }, ['user', 'context']),
    AuthV5DisciplineHistory: object({
      restrictions: { type: 'array', maxItems: 100, items: object({ id: uuid, reason: { type: 'string', nullable: true }, type: { type: 'string' }, startsAt: timestamp, endsAt: optionalTimestamp, liftedAt: optionalTimestamp }) },
      warnings: { type: 'array', maxItems: 100, items: object({ id: uuid, reason: { type: 'string', nullable: true }, issuedAt: timestamp, revokedAt: optionalTimestamp }) },
    }),
    AuthV5Flow: { type: 'object', required: ['flowId'], properties: { flowId: uuid, state: { type: 'string' }, nextStep: { type: 'string' },
      flowNonce: { type: 'string', description: 'Native only. Browser proof is an HttpOnly per-flow cookie. Never a business access token.' },
      authorizationUrl: { type: 'string', format: 'uri' }, verificationTarget: { enum: ['current_phone', 'new_primary'] } } },
    AuthV5AccountSelection: object({ state: { const: 'account_selection_required' }, accounts: { type: 'array', items: ref('AuthV5User') }, flowId: uuid }, ['state', 'accounts']),
    AuthV5WebSelection: object({ state: { const: 'account_selection_required' }, flowId: uuid,
      accounts: { type: 'array', items: object({ id: uuid, role: customerRole, selectable: { type: 'boolean' },
        scope: { type: 'string', enum: ['business', 'limited', 'onboarding', 'unavailable'] } }) },
      missingRole: { ...customerRole, nullable: true }, creatableRole: { ...customerRole, nullable: true },
      availableMethods: { type: 'array', items: loginMethod }, requiresPassword: { type: 'boolean' }, reauthenticated: { type: 'boolean' },
    }),
    AuthV5Accounts: object({ accounts: { type: 'array', items: object({ id: uuid, role, requiresPassword: { type: 'boolean' }, methods: { type: 'array', items: { type: 'string' } } }) } }),
    AuthV5Settings: object({ methods: { type: 'array', items: object({ method: { type: 'string' }, enabled: { type: 'boolean' } }) },
      primary: object({ email: { type: 'string', nullable: true }, phone: { type: 'string', nullable: true }, emailVerified: { type: 'boolean' }, phoneVerified: { type: 'boolean' } }),
      secondary: { type: 'array', items: object({ id: uuid, kind: { enum: ['email','phone'] }, value: { type: 'string' } }) } }),
    AuthV5State: object({ state: { type: 'string' }, id: uuid }, ['state']),
  });
  if (schemas.AuthLoginDto) {
    const identifiers = ['email', 'phone', 'username'];
    schemas.AuthLoginDto.properties.username = { type: 'string', maxLength: 50, pattern: '^[^\\s@]{1,50}$', description: 'Website alias for an Auth UID.' };
    schemas.AuthLoginDto.oneOf = identifiers.map(name => ({ required: [name], not: { anyOf: identifiers.filter(other => other !== name).map(other => ({ required: [other] })) } }));
  }
  if (schemas.AuthProviderStartDto) {
    schemas.AuthProviderStartDto.properties.intent.enum = ['login', 'signup', 'link', 'role_reauth'];
    schemas.AuthProviderStartDto.properties.flowId = { ...uuid, description: 'Current role-selection flow, required for role_reauth.' };
  }
  const createRole = '/api/auth/account/select/create-role';
  if (document.paths[createRole]) schemas.AuthCreateRoleFromSelectionDto = object({
    flowId: uuid, role: customerRole, initialLoginMethod: loginMethod,
    currentPassword: { type: 'string', minLength: 1, maxLength: 1024 },
  }, ['flowId', 'role', 'initialLoginMethod']);
  const publicPaths = new Set(['/api/auth/csrf', '/api/auth/login', '/api/auth/refresh', '/api/auth/signup', '/api/auth/signup/verify',
    '/api/auth/signup/phone', '/api/auth/signup/complete', '/api/auth/flows/{id}', '/api/auth/providers/{provider}/start',
    '/api/auth/providers/callback', '/api/auth/account/select', createRole, '/api/auth/password/forgot', '/api/auth/password/reset', '/api/auth/email/verify', '/api/auth/primary/verify']);
  const session = { oneOf: [ref('AuthV5BrowserSession'), ref('AuthV5NativeSession')] };
  const flow = { anyOf: [ref('AuthV5Flow'), ...session.oneOf, ref('AuthV5AccountSelection'), ref('AuthV5WebSelection'), ref('AuthV5State')] };
  for (const [path, item] of Object.entries(document.paths)) for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    const operation = item[method]; if (!operation) continue;
    if (path === '/api/auth/hooks/send-sms') {
      operation.security = [{ smsHookId: [], smsHookTimestamp: [], smsHookSignature: [] }];
      operation.description = 'Supabase signed raw-body SMS delivery hook. Timestamp, signature and durable replay receipt are required. No business session, browser CSRF or client-supplied verification result.';
      if (operation.responses?.['200']) operation.responses['200'].content = { 'application/json': { schema: object({}) } };
      continue;
    }
    const auth = path.startsWith('/api/auth/');
    if (auth) {
      const isPublic = publicPaths.has(path);
      operation.security = isPublic ? (method === 'get' ? [] : [{ csrfToken: [] }, {}])
        : [{ bearer: [] }, { cookieAuth: [], ...(method === 'get' ? {} : { csrfToken: [] }) }];
      if (path === '/api/auth/refresh') operation.security = [{ refreshCookie: [], csrfToken: [] }, {}];
      operation.description = `${operation.description || ''}\n\nAuth V5: business JWTs are TutorNearMe account sessions, never raw Supabase JWTs. Browser tokens are HttpOnly cookies; native token responses require X-TNM-Client: native with no Cookie, Origin or Fetch Metadata. Empty security alternatives on public writes describe that explicit native transport only, not an anonymous browser CSRF exemption. Flow operations require the matching HttpOnly flow cookie or native flowNonce. Provider start intent=link additionally requires a current account session and reauthentication. Roles, grants and account context are revalidated by the backend.`;
      if (path === '/api/auth/login') operation.description += '\n\nWebsite Learner and Tutor login verifies the UID password through one identifier and opens a role-selection flow, even for a single role. The selected role and its available grant determine the session.';
      if (path === createRole) {
        operation.security = [{ csrfToken: [] }];
        operation.description = 'Website only. Requires the role-selection flow cookie plus the UID password or a fresh proof from the linked provider for a passwordless UID. Provisions the missing role and returns an onboarding session. Activation checks the role declaration, policies and identity, then requires sign-in again.';
      }
      for (const [status, response] of Object.entries(operation.responses ?? {})) {
        if (!status.startsWith('2') || status === '204') continue;
        let schema;
        if (path === '/api/auth/me') schema = ref('AuthV5Me');
        else if (path === '/api/auth/restrictions') schema = ref('AuthV5DisciplineHistory');
        else if (path === '/api/auth/accounts' && method === 'get') schema = ref('AuthV5Accounts');
        else if (path === '/api/auth/methods') schema = ref('AuthV5Settings');
        else if (path === '/api/auth/contacts' || path === '/api/auth/methods/{method}') schema = ref('AuthV5State');
        else if (path === '/api/auth/login') schema = { anyOf: [...session.oneOf, ref('AuthV5AccountSelection'), ref('AuthV5WebSelection')] };
        else if (path === createRole) schema = ref('AuthV5BrowserSession');
        else if (path === '/api/auth/refresh' || path === '/api/auth/account/switch') schema = session;
        else if (/\/api\/auth\/(?:signup|flows|providers|account\/select|accounts$|methods\/[^/]+\/link|primary|email\/verify)/.test(path) && !(path === '/api/auth/accounts' && method === 'get')) schema = flow;
        else if (path === '/api/auth/password/forgot') schema = ref('AuthV5Flow');
        else if (path === '/api/auth/password/reset') schema = object({ state: { type: 'string', enum: ['password_changed'] } });
        if (schema) response.content = { 'application/json': { schema } };
      }
    }
    const requiresAccount = auth ? !publicPaths.has(path) : operation.security?.some(requirement => 'bearer' in requirement);
    if (requiresAccount && path !== '/api/auth/me') {
      operation.parameters ??= [];
      for (const name of ['X-Account-Id', 'X-Account-Context']) if (!operation.parameters.some(p => p.in === 'header' && p.name.toLowerCase() === name.toLowerCase()))
        operation.parameters.push({ in: 'header', name, required: true, schema: uuid, description: 'Exact current account context returned by Auth V5. Stale contexts are rejected with 409.' });
    }
  }
  // The exporter targets OpenAPI 3.0, where single-value enums express constant discriminators.
  const normalize = value => { if (!value || typeof value !== 'object') return; if ('const' in value) { value.enum = [value.const]; delete value.const; } for (const item of Object.values(value)) normalize(item); };
  for (const [name, schema] of Object.entries(schemas)) if (name.startsWith('AuthV5')) normalize(schema);
}
