import React from 'react';
import { Sparkles, CheckSquare, List } from 'lucide-react';
import ReactMarkdown from 'react-markdown';

interface SummaryViewProps {
  summary: string;
}

const SummaryView: React.FC<SummaryViewProps> = ({ summary }) => {
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 relative overflow-hidden group">
      {/* Decorative gradient background for AI feel */}
      <div className="absolute top-0 right-0 w-64 h-64 bg-purple-50 rounded-full blur-3xl -z-10 opacity-50 transform translate-x-1/2 -translate-y-1/2"></div>
      
      <div className="flex items-center gap-2 mb-6 text-purple-700">
        <Sparkles size={20} />
        <h2 className="font-semibold text-lg">AI Summary</h2>
      </div>

      <div className="prose prose-slate max-w-none prose-headings:font-semibold prose-a:text-blue-600">
         <ReactMarkdown
            components={{
              // Customizing list items to look more like Notion blocks
              li: ({node, ...props}) => <li className="my-1" {...props} />,
              ul: ({node, ...props}) => <ul className="list-disc pl-5 space-y-1" {...props} />,
              h1: ({node, ...props}) => <h3 className="text-xl font-bold mt-4 mb-2 text-gray-800" {...props} />,
              h2: ({node, ...props}) => <h4 className="text-lg font-bold mt-4 mb-2 text-gray-800" {...props} />,
              h3: ({node, ...props}) => <h5 className="text-md font-bold mt-3 mb-1 text-gray-800" {...props} />,
              p: ({node, ...props}) => <p className="text-gray-600 leading-relaxed mb-3" {...props} />,
            }}
         >
            {summary}
         </ReactMarkdown>
      </div>
    </div>
  );
};

export default SummaryView;