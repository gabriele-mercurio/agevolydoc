import React, { useEffect, useRef, useState } from 'react';

interface FormattedNumberInputProps {
  value: number | undefined | null;
  onChange: (val: number | undefined) => void;
  placeholder?: string;
  className?: string;
  id?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  min?: number; // se impostato, un valore positivo digitato sotto questa soglia viene riportato al minimo alla perdita del focus
}

export const formatIntegerItalian = (val: number | undefined | null): string => {
  if (val === undefined || val === null || isNaN(val)) return '';
  return Math.round(val).toLocaleString('it-IT');
};

export const parseIntegerItalian = (raw: string): number | undefined => {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '-') return undefined;
  const isNegative = trimmed.startsWith('-');
  const digitsOnly = trimmed.replace(/[^\d]/g, '');
  if (!digitsOnly) return undefined;
  const num = parseInt(digitsOnly, 10);
  if (isNaN(num)) return undefined;
  return isNegative ? -num : num;
};

export const FormattedNumberInput: React.FC<FormattedNumberInputProps> = ({
  value,
  onChange,
  placeholder = '0',
  className = '',
  id,
  disabled = false,
  autoFocus = false,
  min,
}) => {
  const [displayText, setDisplayText] = useState<string>(() => formatIntegerItalian(value));
  const inputRef = useRef<HTMLInputElement>(null);
  const isFocusedRef = useRef<boolean>(false);

  useEffect(() => {
    // If the input is currently focused by the user, avoid clobbering their in-progress typing or clearing
    const currentParsed = parseIntegerItalian(displayText);
    const incomingVal = value === null || value === undefined ? undefined : value;
    if (isFocusedRef.current) {
      if (currentParsed === incomingVal || (displayText === '' && (incomingVal === 0 || incomingVal === undefined))) {
        return;
      }
    }
    setDisplayText(formatIntegerItalian(value));
  }, [value, displayText]);

  const handleFocus = () => {
    isFocusedRef.current = true;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputVal = e.target.value;
    const cursorPosition = e.target.selectionStart || 0;
    
    // Count how many digits were before the cursor before this change
    const digitsBeforeCursor = inputVal.slice(0, cursorPosition).replace(/[^\d]/g, '').length;
    const isNegative = inputVal.trim().startsWith('-');

    if (inputVal.trim() === '' || inputVal.trim() === '-') {
      setDisplayText(inputVal.trim());
      onChange(undefined);
      return;
    }

    const digitsOnly = inputVal.replace(/[^\d]/g, '');
    if (!digitsOnly) {
      setDisplayText(isNegative ? '-' : '');
      onChange(undefined);
      return;
    }

    const parsedNum = parseInt(digitsOnly, 10);
    const finalVal = isNegative ? -parsedNum : parsedNum;
    const formatted = isNegative ? `-${formatIntegerItalian(parsedNum)}` : formatIntegerItalian(parsedNum);

    setDisplayText(formatted);
    onChange(finalVal);

    // Calculate new cursor position
    requestAnimationFrame(() => {
      if (!inputRef.current) return;
      let seenDigits = 0;
      let newCursor = 0;
      for (let i = 0; i < formatted.length; i++) {
        if (/\d/.test(formatted[i])) {
          seenDigits++;
        }
        if (seenDigits === digitsBeforeCursor) {
          newCursor = i + 1;
          break;
        }
      }
      if (seenDigits < digitsBeforeCursor) {
        newCursor = formatted.length;
      }
      if (newCursor === 0 && isNegative) newCursor = 1;
      inputRef.current.setSelectionRange(newCursor, newCursor);
    });
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    if (displayText === '-' || displayText.trim() === '') {
      setDisplayText('');
      onChange(undefined);
    } else {
      let parsed = parseIntegerItalian(displayText);
      if (parsed !== undefined && parsed > 0 && min !== undefined && parsed < min) {
        parsed = min;
      }
      onChange(parsed);
      setDisplayText(formatIntegerItalian(parsed));
    }
  };

  return (
    <input
      ref={inputRef}
      id={id}
      type="text"
      inputMode="numeric"
      value={displayText}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      placeholder={placeholder}
      className={className}
      disabled={disabled}
      autoFocus={autoFocus}
    />
  );
};
