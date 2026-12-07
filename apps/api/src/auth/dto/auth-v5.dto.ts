import {
  IsEmail,
  IsIn,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';

const Optional = () =>
  ValidateIf((_input, value: unknown) => value !== undefined);
const customerRoles = ['learner', 'tutor'];
const methods = ['email_password', 'phone_password', 'google', 'facebook'];

@ValidatorConstraint({ name: 'oneLoginIdentifier', async: false })
class OneLoginIdentifier implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments) {
    const input = args.object as Record<string, unknown>;
    return ['email', 'phone', 'username'].filter(key => input[key] !== undefined).length === 1;
  }
  defaultMessage() {
    return 'Exactly one login identifier is required';
  }
}
@ValidatorConstraint({ name: 'signupIdentifier', async: false })
class SignupIdentifier implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments) {
    const input = args.object as { email?: unknown; phone?: unknown };
    return value === 'email_password'
      ? input.email !== undefined && input.phone === undefined
      : value === 'phone_password' &&
          input.phone !== undefined &&
          input.email === undefined;
  }
  defaultMessage() {
    return 'The signup identifier does not match the method';
  }
}
@ValidatorConstraint({ name: 'oneVerificationProof', async: false })
class OneVerificationProof implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments) {
    const input = args.object as Record<string, unknown>;
    return (
      ['tokenHash', 'otp', 'code', 'recoveryAccessToken'].filter(
        (key) => input[key] !== undefined,
      ).length === 1
    );
  }
  defaultMessage() {
    return 'Exactly one verification proof is required';
  }
}
@ValidatorConstraint({ name: 'contactValue', async: false })
class ContactValue implements ValidatorConstraintInterface {
  validate(kind: unknown, args: ValidationArguments) {
    const { value } = args.object as { value?: unknown };
    if (typeof value !== 'string') return false;
    return kind === 'email'
      ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254
      : kind === 'phone' && /^\+[1-9][0-9]{7,14}$/.test(value);
  }
  defaultMessage() {
    return 'The contact value is invalid';
  }
}

class IdentifierDto {
  @Optional() @IsEmail() @MaxLength(254) email?: string;
  @Optional() @IsString() @Matches(/^\+[1-9][0-9]{7,14}$/) phone?: string;
}
export class AuthLoginDto extends IdentifierDto {
  @IsString() @Length(1, 1024) @Validate(OneLoginIdentifier) password!: string;
  @Optional() @IsString() @Matches(/^[^\s@]{1,50}$/u) username?: string;
  @Optional() @IsIn([...customerRoles, 'admin', 'super_admin']) role?: string;
}
export class AuthOperationDto {
  @IsUUID('4') operationId!: string;
}
export class AuthRefreshDto extends AuthOperationDto {
  @Optional()
  @IsString()
  @Matches(/^[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$/)
  refreshToken?: string;
}
export class AuthSwitchDto extends AuthOperationDto {
  @IsUUID('4') accountId!: string;
  @Optional() @IsString() @Length(1, 1024) password?: string;
}
export class AuthPasswordChangeDto extends AuthOperationDto {
  @IsString() @Length(1, 1024) currentPassword!: string;
  @IsString() @Length(12, 128) newPassword!: string;
}
export class AuthSignupDto extends IdentifierDto {
  @IsIn(['email_password', 'phone_password'])
  @Validate(SignupIdentifier)
  method!: 'email_password' | 'phone_password';
  @IsIn(customerRoles) role!: 'learner' | 'tutor';
  @IsString() @Length(12, 128) password!: string;
  @IsUUID('4') operationId!: string;
  @Optional() @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) flowNonce?: string;
}
export class AuthFlowDto {
  @IsUUID('4') flowId!: string;
  @Optional() @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) flowNonce?: string;
}
export class AuthProofDto extends AuthFlowDto {
  @IsUUID('4') @Validate(OneVerificationProof) declare flowId: string;
  @Optional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{20,256}$/)
  tokenHash?: string;
  @Optional() @IsString() @Matches(/^[0-9]{4,10}$/) otp?: string;
  @Optional() @IsString() @Length(1, 2048) code?: string;
}
export class AuthPrimaryVerifyDto extends AuthProofDto {
  @Optional() @IsUUID('4') operationId?: string;
}
export class AuthPhoneDto extends AuthFlowDto {
  @IsString() @Matches(/^\+[1-9][0-9]{7,14}$/) phone!: string;
}
export class AuthCompleteDto extends AuthFlowDto {
  @Optional() @IsIn(customerRoles) role?: 'learner' | 'tutor';
}
export class AuthProviderStartDto extends AuthOperationDto {
  @IsIn(['login', 'signup', 'link', 'role_reauth']) intent!: 'login' | 'signup' | 'link' | 'role_reauth';
  @Optional() @IsUUID('4') flowId?: string;
  @Optional() @IsIn(['web', 'native']) channel?: 'web' | 'native';
  @Optional() @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) flowNonce?: string;
  @Optional() @IsString() @Length(1, 1024) currentPassword?: string;
}
export class AuthProviderCallbackDto extends AuthFlowDto {
  @IsString() @Length(1, 2048) code!: string;
}
export class AuthSelectAccountDto extends AuthOperationDto {
  @IsUUID('4') flowId!: string;
  @IsUUID('4') accountId!: string;
  @Optional() @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) flowNonce?: string;
}
export class AuthCreateRoleFromSelectionDto extends AuthFlowDto {
  @IsIn(customerRoles) role!: 'learner' | 'tutor';
  @IsIn(methods) initialLoginMethod!: string;
  @Optional() @IsString() @Length(1, 1024) currentPassword?: string;
}
export class AuthForgotDto extends IdentifierDto {
  @IsIn([...customerRoles, 'admin', 'super_admin'])
  @Validate(OneLoginIdentifier)
  role!: 'learner' | 'tutor' | 'admin' | 'super_admin';
}
export class AuthResetDto extends AuthProofDto {
  @Optional()
  @IsString()
  @MaxLength(8192)
  @Matches(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
  recoveryAccessToken?: string;
  @IsString() @Length(12, 128) newPassword!: string;
  @IsUUID('4') operationId!: string;
}
export class AuthCreateAccountDto extends AuthOperationDto {
  @IsIn(customerRoles) role!: 'learner' | 'tutor';
  @IsIn(['email_password', 'phone_password', 'google']) initialLoginMethod!:
    'email_password' | 'phone_password' | 'google';
  @Optional() @IsString() @Length(12, 128) password?: string;
  @Optional() @IsString() @Length(1, 1024) currentPassword?: string;
}
export class AuthMethodLinkDto extends AuthOperationDto {
  @Optional() @IsString() @Length(12, 128) password?: string;
  @Optional() @IsString() @Length(1, 1024) currentPassword?: string;
}
export class AuthContactAddDto extends AuthOperationDto {
  @IsIn(['email', 'phone']) @Validate(ContactValue) kind!: 'email' | 'phone';
  @IsString() @Length(1, 254) value!: string;
}
export class AuthContactRemoveDto extends AuthOperationDto {
  @IsUUID('4') id!: string;
}
export class AuthPrimaryStartDto extends AuthContactAddDto {
  @Optional() @IsString() @Length(1, 1024) currentPassword?: string;
}
export class AuthPrimaryConsentDto extends AuthOperationDto {
  @IsUUID('4') flowId!: string;
  @Optional() @IsString() @Length(1, 1024) currentPassword?: string;
  @Optional() @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) flowNonce?: string;
}
export class AuthProviderParamDto {
  @IsIn(['google', 'facebook']) provider!: 'google' | 'facebook';
}
export class AuthMethodParamDto {
  @IsIn(methods) method!:
    'email_password' | 'phone_password' | 'google' | 'facebook';
}
export class AuthFlowParamDto {
  @IsUUID('4') id!: string;
}
