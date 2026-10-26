import { ArrowRight, Clock3, X } from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  useNavigate,
  useSearchParams,
} from 'react-router-dom';

import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { classOperation } from './learnerClassForm.js';
import { isApiMode } from '../../api/mode.js';
import { weeklySlotLabel } from '../scheduling/weeklySchedule.js';

import {
  concreteScheduleLabel,
} from './profileSelection.js';

import {
  useTutorProposalValidation,
} from '../tutor/TutorWorkspaceState.jsx';

function SelectedGroup({
  title,
  items,
  target,
  onRemove,
  optional = false,
  invalid = false,
  validationKey,
}) {
  return (
    <fieldset
      className={
        'profile-selection-summary' +
        (invalid ? ' is-validation-error' : '')
      }
      data-validation-key={validationKey}
      aria-invalid={invalid || undefined}
    >
      <legend>
        {title}
        {optional ? ' (tùy chọn)' : ' *'}
      </legend>

      {items.length ? (
        <div>
          {items.map((item) => (
            <button
              type="button"
              disabled={isApiMode() && ['subjects', 'levels'].includes(validationKey)}
              key={item.key}
              onClick={() => onRemove(item.key)}
              aria-label={`Bỏ ${item.label}`}
            >
              {item.label}

              <X
                size={14}
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      ) : (
        <a href={`#${target}`}>
          Chọn {title.toLocaleLowerCase('vi-VN')} trong hồ sơ
        </a>
      )}

      {invalid && (
        <small
          className="profile-field-error"
          role="alert"
        >
          Vui lòng hoàn thành mục này.
        </small>
      )}
    </fieldset>
  );
}

const choices = (items) =>
  items.map((item) => ({
    key: item,
    label: item,
  }));

export default function TutorRequestForm({
  tutor,
  sessionMinutes,
  selection,
  onToggle,
  onRemoveRange,
  onValidationErrors,
}) {
  const navigate = useNavigate();

  const { createRequest } = useDemoDomain();

  const [params] = useSearchParams();

  const [goal, setGoal] = useState(
    params.get('goal') || ''
  );
  const [submitError, setSubmitError] = useState('');

  const [validationAttempted, setValidationAttempted] =
    useState(false);

  const goalRef = useRef(null);
  const operation = useRef(null);

  const ranges = selection.proposals;

  const { validProposal } =
    useTutorProposalValidation(tutor);

  const proposalsValid = isApiMode() ? ranges.every(row => row.id && row.end - row.start >= sessionMinutes) : ranges.every(
    (proposal, index) =>
      validProposal(
        proposal,
        ranges.slice(0, index)
      )
  );

  const errors = {
    subjects:
      (isApiMode() ? selection.subjects.length !== 1 : selection.subjects.length === 0),

    levels: !isApiMode() && selection.levels.length === 0,

    proposals:
      ranges.length === 0 ||
      !proposalsValid,

    formats:
      (isApiMode() ? selection.formats.length !== 1 : selection.formats.length === 0),

    goal:
      !goal.trim(),
  };

  const ready =
    !Object.values(errors).some(Boolean);

  /*
   * Sau lần submit đầu tiên:
   * lỗi được cập nhật liên tục.
   *
   * Người dùng điền xong mục nào thì
   * viền đỏ của mục đó tự biến mất.
   */
  useEffect(() => {
    if (!validationAttempted) return;

    onValidationErrors?.(errors);
  }, [
    validationAttempted,
    selection.subjects.length,
    selection.levels.length,
    ranges.length,
    proposalsValid,
    selection.formats.length,
    goal,
    onValidationErrors,
  ]);

  const scrollToFirstError = (
    currentErrors
  ) => {
    const order = [
      'subjects',
      'levels',
      'proposals',
      'formats',
      'goal',
    ];

    const firstKey = order.find(
      (key) => currentErrors[key]
    );

    if (!firstKey) return;

    /*
     * Với các lựa chọn nằm bên trái,
     * scroll tới đúng section mà user
     * cần thao tác.
     */
    const sourceTargets = {
      subjects: 'profile-subjects',
      levels: 'profile-subjects',
      proposals: 'profile-calendar',
      formats: 'profile-location',
      areas: 'profile-location',
    };

    if (firstKey === 'goal') {
      goalRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });

      window.setTimeout(() => {
        goalRef.current?.focus({
          preventScroll: true,
        });
      }, 350);

      return;
    }

    const target = document.getElementById(
      sourceTargets[firstKey]
    );

    if (!target) return;

    target.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });

    /*
     * Sau khi scroll, focus vào control
     * đầu tiên trong section nếu có.
     */
    window.setTimeout(() => {
      const firstControl =
        target.querySelector(
          'button:not(:disabled), a[href], input, select, textarea'
        );

      firstControl?.focus({
        preventScroll: true,
      });
    }, 350);
  };

  const submit = async (event) => {
    event.preventDefault();

    setValidationAttempted(true);
    onValidationErrors?.(errors);

    if (!ready) {
      requestAnimationFrame(() => {
        scrollToFirstError(errors);
      });

      return;
    }

    const proposals = ranges.map(
      ({
        id,
        date,
        start,
        end,
      }) => ({
        id,
        date,
        start,
        end,
      })
    );

    const payload = {
        tutorId: tutor.id,
        offeringId: tutor.selectedOffering?.id,

        subjects:
          selection.subjects,

        subject:
          selection.subjects.join(', '),

        levels:
          selection.levels,

        proposals: isApiMode() ? ranges : proposals,

        schedule:
          (isApiMode() ? ranges.map(weeklySlotLabel) : proposals.map(concreteScheduleLabel)).join('; '),

        formats:
          selection.formats,

        format:
          selection.formats.join(', '),

        areas:
          selection.areas?.length ? selection.areas : (tutor.areas?.length ? tutor.areas : [tutor.location || 'TP. Hồ Chí Minh']),

        goal:
          goal.trim(),

        status: 'pending',
    };
    operation.current = classOperation(operation.current, payload);
    const result = await createRequest({ ...payload, operationId: operation.current.id });

    if (result.error) { setSubmitError(result.error); return; }
    navigate(`/requests/${result.id}`);
  };

  const showError = (key) =>
    validationAttempted &&
    errors[key];

  return (
    <form
      className="profile-request"
      id="profile-request"
      onSubmit={submit}
      noValidate
    >
      <div className="profile-request__overview">
        <div className="profile-request__rate">
          <span>{isApiMode() ? 'Học phí cố định của lớp' : 'Học phí minh họa'}</span>
          <strong>{isApiMode() ? tutor.selectedOffering?.feePerSessionMinor ? `${BigInt(tutor.selectedOffering.feePerSessionMinor).toLocaleString('vi-VN')}đ` : 'Chưa có học phí công bố' : `${new Intl.NumberFormat('vi-VN').format(tutor.price)}đ`} <small>/ buổi</small></strong>
          <span><Clock3 size={15} aria-hidden="true" /> {sessionMinutes} phút / buổi</span>
        </div>

        <h2>
          Gửi yêu cầu học
        </h2>

        <p>
          {isApiMode() ? 'Gửi yêu cầu chưa trừ tiền. Sau khi gửi, xác nhận giữ toàn bộ học phí trong chi tiết yêu cầu để gia sư có thể nhận.' : 'Môn học, lịch và hình thức bạn chọn tự cập nhật ở đây.'}
        </p>

        <SelectedGroup
          title="Môn học"
          items={choices(
            selection.subjects
          )}
          target="profile-subjects"
          validationKey="subjects"
          invalid={showError(
            'subjects'
          )}
          onRemove={(key) =>
            onToggle(
              'subjects',
              key
            )
          }
        />

        <SelectedGroup
          title="Cấp độ"
          items={choices(
            selection.levels
          )}
          target="profile-subjects"
          validationKey="levels"
          invalid={showError('levels')}
          onRemove={(key) =>
            onToggle(
              'levels',
              key
            )
          }
        />

        <SelectedGroup
          title="Khung giờ mong muốn"
          items={ranges.map(
            (range) => ({
              key:
                (range.id || range.date) +
                ':' +
                range.start +
                ':' +
                range.end,

              label:
                isApiMode() ? weeklySlotLabel(range) : concreteScheduleLabel(range),
            })
          )}
          target="profile-calendar"
          validationKey="proposals"
          invalid={showError(
            'proposals'
          )}
          onRemove={(key) =>
            onRemoveRange(
              ranges.find(
                (range) =>
                  (range.id || range.date) +
                    ':' +
                    range.start +
                    ':' +
                    range.end ===
                  key
              )
            )
          }
        />

        <SelectedGroup
          title="Hình thức học"
          items={choices(
            selection.formats
          )}
          target="profile-location"
          validationKey="formats"
          invalid={showError(
            'formats'
          )}
          onRemove={(key) =>
            onToggle(
              'formats',
              key
            )
          }
        />
      </div>

      <div className="profile-request__sticky-action">
        <label
          className={
            showError('goal')
              ? 'is-validation-error'
              : ''
          }
        >
          Mong muốn học tập *

          <textarea
            ref={goalRef}
            rows="4"
            value={goal}
            aria-required="true"
            aria-invalid={
              showError('goal') ||
              undefined
            }
            onChange={(event) =>
              setGoal(
                event.target.value
              )
            }
            placeholder="Mục tiêu học, phần cần hỗ trợ và lưu ý cho gia sư..."
          />

          {showError('goal') && (
            <small
              className="profile-field-error"
              role="alert"
            >
              Vui lòng nhập mong muốn học tập.
            </small>
          )}
        </label>

        {!ready &&
          !validationAttempted && (
            <small>
              Chọn ít nhất một môn, cấp độ, khung
              giờ, hình thức và nhập mục
              tiêu.
            </small>
          )}

        {!proposalsValid && (
          <small
            role="alert"
            className="schedule-error"
          >
            Lịch rảnh hoặc thời lượng đã
            thay đổi. Bỏ khung giờ không
            còn phù hợp và chọn lại.
          </small>
        )}
        {submitError && <small role="alert" className="schedule-error">{submitError}</small>}

        {validationAttempted &&
          !ready && (
            <small
              className="profile-validation-summary"
              role="alert"
            >
              Vui lòng hoàn thành các mục
              được đánh dấu đỏ trước khi
              gửi yêu cầu.
            </small>
          )}

        <button
          className="button button--primary button--md"
          type="submit"
        >
          Gửi yêu cầu học
          <ArrowRight size={17} />
        </button>

        <small>
          Yêu cầu DEMO được lưu trong trình duyệt, chưa gửi tới API. Gửi yêu cầu thật cần xác minh danh tính bởi máy chủ; lịch đề xuất chưa phải lịch đã xác nhận.
        </small>
      </div>
    </form>
  );
}
