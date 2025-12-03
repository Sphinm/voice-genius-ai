import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Mic, Square, Loader2, RefreshCw, AlertCircle, Globe, Wand2, Keyboard, AudioWaveform, Send } from 'lucide-react';
import { AppStatus, SpeechRecognition } from './types';
import Visualizer from './components/Visualizer';
import TranscriptView from './components/TranscriptView';
import SummaryView from './components/SummaryView';
import { formatTime } from './services/utils';
import { summarizeTranscription, refineTranscription, parseUrlContent } from './services/geminiService';

const App: React.FC = () => {
  const [status, setStatus] = useState<AppStatus>(AppStatus.IDLE);
  const [recordingTime, setRecordingTime] = useState(0);
  const [transcription, setTranscription] = useState<string>("");
  const [summary, setSummary] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Input Mode State
  const [inputMode, setInputMode] = useState<'voice' | 'text'>('voice');
  const [manualText, setManualText] = useState<string>("");

  // Refs for Media (Visualizer)
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  
  // Refs for Logic
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const desiredRecordingStateRef = useRef<boolean>(false);
  const timerRef = useRef<number | null>(null);

  // Refs for Transcription Persistence
  const accumulatedTranscriptRef = useRef<string>("");

  // --- Web Speech API Logic ---
  const setupSpeechRecognition = useCallback(() => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      throw new Error("Web Speech API is not supported in this browser. Please use Chrome.");
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognition();

    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'zh-CN'; // Default to Simplified Chinese

    recognition.onresult = (event) => {
      let interimTranscript = '';
      
      // event.resultIndex is the index of the first result that has changed
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const result = event.results[i];
        const transcript = result[0].transcript;

        if (result.isFinal) {
          // Immediately commit final results to safe storage
          const separator = accumulatedTranscriptRef.current ? ' ' : '';
          accumulatedTranscriptRef.current += separator + transcript;
        } else {
          interimTranscript += transcript;
        }
      }

      // Update UI: Safe History + Current Unstable Speech
      const separator = accumulatedTranscriptRef.current && interimTranscript ? ' ' : '';
      setTranscription(accumulatedTranscriptRef.current + separator + interimTranscript);
    };

    recognition.onerror = (event) => {
      console.error("Speech recognition error", event.error);
      if (event.error === 'not-allowed') {
        setErrorMsg("Microphone permission denied.");
        stopRecording();
      }
      // Ignore 'no-speech' and other minor errors, let auto-restart handle continuity
    };

    recognition.onend = () => {
      // Auto-restart if user still wants to record
      if (desiredRecordingStateRef.current) {
        console.log("Speech API ended, restarting...");
        try {
          // Add a small delay to prevent rapid-fire restart loops if error persists
          setTimeout(() => {
             if (desiredRecordingStateRef.current && recognitionRef.current) {
                try {
                  recognitionRef.current.start();
                } catch(e) { console.error("Restart failed", e); }
             }
          }, 100);
        } catch (e) {
          console.error("Failed to restart recognition", e);
        }
      }
    };

    recognitionRef.current = recognition;
  }, []);

  // --- Voice Controls ---

  const startRecording = async () => {
    try {
      setErrorMsg(null);
      
      // Reset State
      setTranscription("");
      setSummary("");
      setRecordingTime(0);
      accumulatedTranscriptRef.current = "";
      
      desiredRecordingStateRef.current = true;
      
      // 1. Setup Visualizer Stream (Eye Candy)
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        // AudioContext is needed for the Visualizer component to work
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      } catch (err) {
        console.warn("Visualizer failed to start (mic permission?)", err);
      }

      // 2. Setup & Start Speech Recognition (Logic)
      setupSpeechRecognition();
      if (recognitionRef.current) {
        recognitionRef.current.start();
        setStatus(AppStatus.RECORDING);
      }

      // 3. Start Timer
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = window.setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);

    } catch (err: any) {
      console.error(err);
      setErrorMsg(err.message || "Failed to start recording.");
      setStatus(AppStatus.ERROR);
      desiredRecordingStateRef.current = false;
    }
  };

  const stopRecording = async () => {
    desiredRecordingStateRef.current = false;
    
    // Stop Timer
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    // Stop Speech API
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }

    // Stop Visualizer
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }

    // Ensure state matches the final accumulated text
    const finalFullText = accumulatedTranscriptRef.current;
    
    if (!finalFullText.trim()) {
      setStatus(AppStatus.IDLE);
      setTranscription("");
      return;
    }

    // Update UI to show raw text first
    setTranscription(finalFullText);

    try {
      // Step 1: Refine Transcription (Fixing "Dumb" ASR errors)
      setStatus(AppStatus.PROCESSING_AUDIO);
      const refinedText = await refineTranscription(finalFullText);
      setTranscription(refinedText);

      // Step 2: Start Summarization with Refined Text
      setStatus(AppStatus.PROCESSING_SUMMARY);
      const generatedSummary = await summarizeTranscription(refinedText);
      setSummary(generatedSummary);
      setStatus(AppStatus.COMPLETED);

    } catch (err) {
      console.error(err);
      setErrorMsg("Failed to process text. Please check your network or API Key.");
      setStatus(AppStatus.ERROR);
    }
  };

  // --- Text Controls ---

  const handleManualSubmit = async () => {
    if (!manualText.trim()) return;
    
    try {
      setErrorMsg(null);
      let contentToSummarize = manualText;

      // Check if input is a URL
      const isUrl = /^(https?:\/\/[^\s]+)$/i.test(manualText.trim());

      if (isUrl) {
        setStatus(AppStatus.PROCESSING_AUDIO); // Reusing logic state for "Processing Input"
        // 1. Parse URL Content (Crawler)
        const parsedContent = await parseUrlContent(manualText);
        setTranscription(parsedContent); // Show the extracted content to the user
        contentToSummarize = parsedContent;
      } else {
        // Plain text
        setTranscription(manualText);
      }
      
      setStatus(AppStatus.PROCESSING_SUMMARY);
      const generatedSummary = await summarizeTranscription(contentToSummarize);
      setSummary(generatedSummary);
      setStatus(AppStatus.COMPLETED);
    } catch (err) {
      console.error(err);
      setErrorMsg("Failed to generate summary. Please check your network or API Key.");
      setStatus(AppStatus.ERROR);
    }
  };

  const reset = () => {
    desiredRecordingStateRef.current = false;
    setStatus(AppStatus.IDLE);
    setTranscription("");
    setSummary("");
    setRecordingTime(0);
    setErrorMsg(null);
    setManualText("");
    accumulatedTranscriptRef.current = "";
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      desiredRecordingStateRef.current = false;
      if (recognitionRef.current) recognitionRef.current.abort();
      if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const isBusy = status === AppStatus.RECORDING || status === AppStatus.PROCESSING_AUDIO || status === AppStatus.PROCESSING_SUMMARY;

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-gray-900 p-4 md:p-8 font-sans">
      <div className="max-w-3xl mx-auto">
        
        {/* Header */}
        <header className="mb-8 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-gray-800 mb-2">NoteGenius</h1>
          <p className="text-gray-500 flex items-center justify-center gap-2">
            <Globe size={14} />
            Voice & Text/URL to Notion Summary
          </p>
        </header>

        {/* Mode Switcher Tabs */}
        <div className="flex justify-center mb-6">
          <div className="bg-white p-1 rounded-lg border border-gray-200 shadow-sm inline-flex">
            <button
              onClick={() => !isBusy && setInputMode('voice')}
              className={`flex items-center gap-2 px-6 py-2 rounded-md text-sm font-medium transition-all ${
                inputMode === 'voice' 
                  ? 'bg-black text-white shadow-md' 
                  : 'text-gray-500 hover:bg-gray-50'
              } ${isBusy ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <AudioWaveform size={16} />
              Voice Note
            </button>
            <button
              onClick={() => !isBusy && setInputMode('text')}
              className={`flex items-center gap-2 px-6 py-2 rounded-md text-sm font-medium transition-all ${
                inputMode === 'text' 
                  ? 'bg-black text-white shadow-md' 
                  : 'text-gray-500 hover:bg-gray-50'
              } ${isBusy ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <Keyboard size={16} />
              Text / URL
            </button>
          </div>
        </div>

        {/* Main Input Interface */}
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-8 mb-8 transition-all duration-300 relative">
          
          {/* Status Indicator */}
          <div className="flex justify-center mb-8 h-6">
            {status === AppStatus.IDLE && (
               <div className="text-gray-400 text-sm font-medium uppercase tracking-wider">
                 {inputMode === 'voice' ? 'Ready to Record' : 'Enter Text or URL to Summarize'}
               </div>
            )}
            {status === AppStatus.RECORDING && (
               <div className="flex items-center gap-2 text-red-500 animate-pulse font-medium">
                 <div className="w-2 h-2 rounded-full bg-red-500"></div>
                 Recording... {formatTime(recordingTime)}
               </div>
            )}
            {status === AppStatus.PROCESSING_AUDIO && (
               <div className="flex items-center gap-2 text-blue-600 font-medium">
                 <Wand2 className="animate-spin" size={16} />
                 {inputMode === 'voice' ? 'Refining Transcription...' : 'Parsing URL Content...'}
               </div>
            )}
            {status === AppStatus.PROCESSING_SUMMARY && (
               <div className="flex items-center gap-2 text-purple-600 font-medium">
                 <Loader2 className="animate-spin" size={16} />
                 Generating Bilingual Summary...
               </div>
            )}
            {status === AppStatus.COMPLETED && (
               <div className="flex items-center gap-2 text-green-600 font-medium">
                 Done
               </div>
            )}
             {status === AppStatus.ERROR && (
               <div className="flex items-center gap-2 text-red-600 font-medium">
                 <AlertCircle size={16} />
                 Error
               </div>
            )}
          </div>

          {/* CONTENT: VOICE MODE */}
          {inputMode === 'voice' && (
            <div className="flex flex-col items-center gap-6 animate-in fade-in duration-300">
              {/* Visualizer Area */}
              <div className="w-full h-16 bg-gray-50 rounded-lg flex items-center justify-center overflow-hidden border border-gray-100 relative">
                {status === AppStatus.RECORDING ? (
                   <Visualizer stream={streamRef.current} isRecording={status === AppStatus.RECORDING} />
                ) : (
                  <div className="flex gap-1 items-end h-8">
                    {[...Array(20)].map((_, i) => (
                      <div key={i} className="w-1 bg-gray-200 rounded-full" style={{ height: `${Math.random() * 100}%` }}></div>
                    ))}
                  </div>
                )}
              </div>

              {/* Record Button */}
              <div className="flex gap-4">
                {status === AppStatus.IDLE || status === AppStatus.COMPLETED || status === AppStatus.ERROR ? (
                  <button 
                    onClick={startRecording}
                    className="group flex items-center justify-center w-16 h-16 rounded-full bg-black hover:bg-gray-800 text-white transition-all shadow-xl hover:scale-105 active:scale-95"
                  >
                    <Mic size={24} className="group-hover:text-red-400 transition-colors" />
                  </button>
                ) : status === AppStatus.RECORDING ? (
                   <button 
                    onClick={stopRecording}
                    className="flex items-center justify-center w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 text-white transition-all shadow-xl hover:scale-105 active:scale-95"
                  >
                    <Square size={24} fill="currentColor" />
                  </button>
                ) : (
                  <button disabled className="flex items-center justify-center w-16 h-16 rounded-full bg-gray-100 text-gray-400 cursor-not-allowed">
                    <div className="w-4 h-4 bg-gray-400 rounded animate-bounce"></div>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* CONTENT: TEXT MODE */}
          {inputMode === 'text' && (
            <div className="w-full animate-in fade-in duration-300">
               <textarea
                 value={manualText}
                 onChange={(e) => setManualText(e.target.value)}
                 placeholder="Paste your notes, article text, or a URL (e.g., https://example.com) here..."
                 className="w-full h-40 p-4 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-purple-500 focus:border-transparent outline-none resize-none text-gray-700 leading-relaxed"
                 disabled={isBusy}
               />
               <div className="flex justify-center mt-6">
                 <button
                   onClick={handleManualSubmit}
                   disabled={!manualText.trim() || isBusy}
                   className={`flex items-center gap-2 px-8 py-3 rounded-full font-medium transition-all ${
                     !manualText.trim() || isBusy
                       ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                       : 'bg-black text-white hover:bg-gray-800 shadow-lg hover:shadow-xl active:scale-95'
                   }`}
                 >
                   {isBusy ? (
                     <Loader2 className="animate-spin" size={18} />
                   ) : (
                     <Send size={18} />
                   )}
                   Generate Summary
                 </button>
               </div>
            </div>
          )}
          
          {/* Reset Button (Shared) */}
          {(status === AppStatus.COMPLETED || status === AppStatus.ERROR) && (
            <button 
              onClick={reset}
              className="absolute right-6 top-6 p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-all"
              title="Reset"
            >
              <RefreshCw size={20} />
            </button>
          )}

           {errorMsg && (
            <div className="mt-6 p-3 bg-red-50 text-red-600 text-sm rounded-lg text-center animate-in fade-in">
              {errorMsg}
            </div>
          )}

        </div>

        {/* Real-time Transcription Display (Only for Voice) */}
        {status === AppStatus.RECORDING && inputMode === 'voice' && transcription && (
           <div className="animate-in fade-in slide-in-from-bottom-2 duration-500 mb-6">
             <div className="flex items-center gap-2 text-gray-500 mb-2 px-1">
               <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
               <span className="text-xs font-semibold uppercase tracking-wide">
                 Live Transcript
               </span>
             </div>
             <TranscriptView text={transcription} />
           </div>
        )}

        {/* Final Results Area */}
        {status === AppStatus.COMPLETED && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
            <SummaryView summary={summary} />
            {/* Show Source Text (Transcription or Manual Input) */}
            <TranscriptView text={transcription} />
          </div>
        )}

      </div>
    </div>
  );
};

export default App;