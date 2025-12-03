import React from 'react';
import { FileText, Copy } from 'lucide-react';

interface TranscriptViewProps {
  text: string;
}

const TranscriptView: React.FC<TranscriptViewProps> = ({ text }) => {
  const handleCopy = () => {
    navigator.clipboard.writeText(text);
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 mb-6">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2 text-gray-700">
          <FileText size={20} />
          <h2 className="font-semibold text-lg">Transcription</h2>
        </div>
        <button 
          onClick={handleCopy}
          className="text-gray-400 hover:text-gray-600 transition-colors"
          title="Copy text"
        >
          <Copy size={18} />
        </button>
      </div>
      <div className="prose prose-sm max-w-none text-gray-600 leading-relaxed whitespace-pre-wrap">
        {text}
      </div>
    </div>
  );
};

export default TranscriptView;