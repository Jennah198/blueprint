"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Renders AI-written Markdown safely: raw HTML in the text is ignored (no rehype-raw), and links
 * only work for http(s) URLs and open in a new tab without access to this page.
 */
export function Markdown({ text, className = "" }: { text: string; className?: string }) {
  return (
    <div className={`prose-bp ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          a: ({ href, children }) => /^https?:\/\//.test(href ?? "")
            ? <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>
            : <span>{children}</span>,
          img: () => null,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
