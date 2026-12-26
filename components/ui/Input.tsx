import { forwardRef } from 'react';
import type { InputHTMLAttributes } from 'react';

// 文字輸入 primitive。樣式見 app/ui.css。
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className = '', ...rest }, ref) {
    return <input ref={ref} className={`ui-input ${className}`} {...rest} />;
  }
);
