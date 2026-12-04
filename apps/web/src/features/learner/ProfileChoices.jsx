import { Check } from 'lucide-react';

export default function ProfileChoices({ title, options, selected, onToggle, disabled = false }) {
  return (
    <fieldset className="profile-choices">
      <legend>{title}</legend>
      <div className="profile-choices__list">
        {options.map((option) => {
          const isSelected = selected.includes(option);
          return (
            <button
              key={option}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              className={`profile-choice-chip ${isSelected ? 'is-selected' : ''}`}
              onClick={() => onToggle(option)}
            >
              {isSelected && <Check size={15} aria-hidden="true" />}
              <span>{option}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
