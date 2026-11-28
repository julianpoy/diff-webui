import 'react';

declare module 'react' {
  interface CSSProperties {
    '--gutter-digits'?: string;
    '--code-size'?: string;
  }
}
