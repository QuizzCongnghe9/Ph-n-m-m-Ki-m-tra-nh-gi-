import React from 'react';
import katex from 'katex';

interface MathTextProps {
  text: string;
  className?: string;
}

interface Token {
  kind: 'text' | 'inline-math' | 'display-math';
  value: string;
}

function tokenizeMath(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let textBuf = '';

  const flushText = () => {
    if (textBuf.length > 0) {
      tokens.push({ kind: 'text', value: textBuf });
      textBuf = '';
    }
  };

  while (i < input.length) {
    if (input[i] === '\\' && input[i + 1] === '$') {
      textBuf += '$';
      i += 2;
      continue;
    }

    if (input[i] === '$' && input[i + 1] === '$') {
      const endIdx = input.indexOf('$$', i + 2);
      if (endIdx !== -1) {
        flushText();
        tokens.push({ kind: 'display-math', value: input.slice(i + 2, endIdx) });
        i = endIdx + 2;
        continue;
      }
    }

    if (input[i] === '$') {
      let endIdx = i + 1;
      let found = false;
      while (endIdx < input.length) {
        if (input[endIdx] === '\\' && endIdx + 1 < input.length) {
          endIdx += 2;
          continue;
        }
        if (input[endIdx] === '$') {
          found = true;
          break;
        }
        endIdx += 1;
      }
      if (found && endIdx > i + 1) {
        flushText();
        tokens.push({ kind: 'inline-math', value: input.slice(i + 1, endIdx) });
        i = endIdx + 1;
        continue;
      }
    }

    textBuf += input[i];
    i += 1;
  }

  flushText();
  return tokens;
}

function renderLatexToHtml(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return tex;
  }
}

export const MathText: React.FC<MathTextProps> = ({ text, className = '' }) => {
  if (!text) return null;

  const tokens = tokenizeMath(text);

  return (
    <span className={className}>
      {tokens.map((token, idx) => {
        if (token.kind === 'text') {
          const textLines = token.value.split(/\r?\n/);
          return (
            <React.Fragment key={idx}>
              {textLines.map((line, lineIdx) => (
                <React.Fragment key={lineIdx}>
                  {line}
                  {lineIdx < textLines.length - 1 && <br />}
                </React.Fragment>
              ))}
            </React.Fragment>
          );
        }
        const isDisplay = token.kind === 'display-math';
        const html = renderLatexToHtml(token.value, isDisplay);
        if (isDisplay) {
          return (
            <span
              key={idx}
              className="block my-2"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }
        return (
          <span
            key={idx}
            className="inline-block align-baseline mx-0.5"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
};
