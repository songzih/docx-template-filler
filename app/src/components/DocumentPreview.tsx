interface DocumentPreviewProps {
  html: string;
  title: string;
}

export function DocumentPreview({ html, title }: DocumentPreviewProps) {
  return (
    <div className="bg-white rounded-xl border shadow-sm">
      <div className="px-5 py-3 border-b bg-gray-50/50 rounded-t-xl">
        <span className="text-sm font-medium text-gray-700">{title}</span>
      </div>
      <div className="p-8">
        <div
          className="doc-preview"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </div>
  );
}
