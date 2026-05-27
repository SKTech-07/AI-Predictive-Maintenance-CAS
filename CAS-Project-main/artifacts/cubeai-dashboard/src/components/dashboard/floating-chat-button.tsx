import { FormEvent, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bot,
  ChevronRight,
  ClipboardList,
  MessageCircle,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  UserRound,
  X,
  Maximize2,
  Minimize2,
  Activity,
  AlertTriangle
} from "lucide-react";
import { machines, priorityAlerts, failurePredictions, maintenanceSchedule } from "@/data/dashboard-data";
import { cn } from "@/lib/utils";
import { notify } from "@/components/dashboard/toast-host";
import { usePredictions } from "@/context/prediction-context";

type Message = {
  id: number;
  role: "assistant" | "user";
  text: string;
};

const quickPrompts = [
  "Plant summary",
  "Pressure Screen issue",
  "Current alerts",
  "Next maintenance"
];

const initialMessages: Message[] = [
  {
    id: 1,
    role: "assistant",
    text: "Welcome to CubeAI Copilot. I can help with machine health, alerts, RUL predictions, failure codes, and maintenance actions."
  }
];

export function FloatingChatButton() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [typing, setTyping] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const { machines: liveMachines, predictions: livePredictions, aggregates: liveAggregates } = usePredictions();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, typing, open]);

  // Reset maximize state when chat is closed
  useEffect(() => {
    if (!open) {
      setIsMaximized(false);
    }
  }, [open]);

  async function submitQuestion(question: string) {
    const trimmed = question.trim();
    if (!trimmed) return;

    const newUserMsg: Message = { id: Date.now(), role: "user", text: trimmed };
    const updatedMessages = [...messages, newUserMsg];
    setMessages(updatedMessages);
    setInput("");
    setTyping(true);

    try {
      const history = updatedMessages.map(msg => ({
        role: msg.role,
        content: msg.text
      }));

      const res = await fetch("/api/v1/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messages: history,
          liveData: {
            machines: liveMachines,
            predictions: livePredictions,
            aggregates: liveAggregates
          }
        })
      });

      if (!res.ok) {
        throw new Error(`Server returned ${res.status}`);
      }

      const data = await res.json();
      const answer = data.message || "No response received.";

      setMessages((items) => [
        ...items,
        { id: Date.now() + 1, role: "assistant", text: answer }
      ]);
    } catch (err: any) {
      notify("Copilot Error", err.message || "An unexpected error occurred.");
      setMessages((items) => [
        ...items,
        { id: Date.now() + 1, role: "assistant", text: `I encountered an error trying to connect to Gemini: ${err.message}` }
      ]);
    } finally {
      setTyping(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitQuestion(input);
  }

  function handleReport() {
    notify("Copilot report generated", "A plant health summary was prepared from the current dashboard data.");
    submitQuestion("Generate report");
  }

  // Custom inline style renderer to correctly parse bold (**), inline code (`), and lists
  function parseInlineStyles(text: string) {
    // Split on **bold** tags
    const boldParts = text.split(/(\*\*.*?\*\*)/g);
    return boldParts.map((part, i) => {
      if (part.startsWith("**") && part.endsWith("**")) {
        return <strong key={i} className="font-extrabold text-slate-950">{part.slice(2, -2)}</strong>;
      }
      
      // Split on `inline code` backticks
      const codeParts = part.split(/(`.*?`)/g);
      return codeParts.map((subPart, j) => {
        if (subPart.startsWith("`") && subPart.endsWith("`")) {
          return (
            <code key={j} className="rounded-md bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-xs font-bold text-blue-700">
              {subPart.slice(1, -1)}
            </code>
          );
        }
        return subPart;
      });
    });
  }

  // Custom Markdown parser to format Gemini chat responses beautifully
  function parseMarkdown(text: string) {
    if (!text) return null;
    
    // Split by fenced code blocks (```code```)
    const codeBlockParts = text.split(/(```[\s\S]*?```)/g);
    
    return codeBlockParts.map((part, index) => {
      if (part.startsWith("```") && part.endsWith("```")) {
        const codeContent = part.slice(3, -3).trim();
        return (
          <pre key={index} className="my-2.5 overflow-x-auto rounded-xl bg-slate-900 p-3 text-[11px] font-mono text-slate-100 shadow-inner">
            <code>{codeContent}</code>
          </pre>
        );
      }
      
      // Format bulleted lists, numbered lists, headings, and lines
      const lines = part.split("\n");
      return (
        <div key={index} className="space-y-1.5">
          {lines.map((line, lineIdx) => {
            const trimmedLine = line.trim();
            
            // Bullet list item
            if (trimmedLine.startsWith("- ") || trimmedLine.startsWith("* ")) {
              const content = line.replace(/^[\s*-]+/, "");
              return (
                <ul key={lineIdx} className="list-disc pl-5 my-0.5">
                  <li className="text-slate-700">{parseInlineStyles(content)}</li>
                </ul>
              );
            }
            
            // Numbered list item
            const numberedMatch = trimmedLine.match(/^(\d+)\.\s(.*)/);
            if (numberedMatch) {
              const content = numberedMatch[2];
              return (
                <ol key={lineIdx} className="list-decimal pl-5 my-0.5">
                  <li className="text-slate-700">{parseInlineStyles(content)}</li>
                </ol>
              );
            }
            
            // Headings
            if (trimmedLine.startsWith("### ")) {
              return <h4 key={lineIdx} className="text-sm font-extrabold text-slate-900 tracking-tight mt-3">{parseInlineStyles(trimmedLine.slice(4))}</h4>;
            }
            if (trimmedLine.startsWith("## ")) {
              return <h3 key={lineIdx} className="text-base font-extrabold text-slate-900 tracking-tight mt-3">{parseInlineStyles(trimmedLine.slice(3))}</h3>;
            }
            if (trimmedLine.startsWith("# ")) {
              return <h2 key={lineIdx} className="text-lg font-extrabold text-slate-950 tracking-tight mt-3">{parseInlineStyles(trimmedLine.slice(2))}</h2>;
            }
            
            // Blank lines
            if (trimmedLine === "") {
              return <div key={lineIdx} className="h-1.5" />;
            }
            
            // Normal paragraph line
            return <p key={lineIdx} className="leading-relaxed">{parseInlineStyles(line)}</p>;
          })}
        </div>
      );
    });
  }

  return (
    <div className="fixed bottom-4 right-4 z-[55] sm:bottom-6 sm:right-6">
      <AnimatePresence>
        {open ? (
          <motion.section
            className={cn(
              "mb-4 flex flex-col overflow-hidden rounded-[26px] border border-slate-200 bg-white shadow-[0_28px_90px_rgba(15,23,42,0.22)] transition-all duration-300 ease-in-out",
              isMaximized
                ? "h-[min(760px,calc(100vh-108px))] w-[calc(100vw-32px)] md:w-[940px]"
                : "h-[min(640px,calc(100vh-108px))] w-[calc(100vw-32px)] sm:w-[420px]"
            )}
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 260, damping: 28 }}
            role="dialog"
            aria-label="CubeAI Copilot"
          >
            <div className="h-1.5 bg-gradient-to-r from-[#1F5BFF] via-[#24A7FF] to-[#56D6FF] shrink-0" />

            <div className="flex flex-1 overflow-hidden">
              
              {/* Left Pane: Chat Window */}
              <div className="flex flex-col flex-1 min-w-0 h-full">
                
                {/* Header */}
                <header className="border-b border-slate-100 bg-white px-5 py-4 shrink-0">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="relative grid h-12 w-12 place-items-center rounded-2xl bg-blue-50 text-blue-700 ring-1 ring-blue-100">
                        <Bot className="h-7 w-7" />
                        <span className="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                      </div>
                      <div>
                        <h2 className="text-lg font-extrabold tracking-[-0.02em] text-slate-950">CubeAI Copilot</h2>
                        <div className="mt-1 flex items-center gap-2 text-xs font-bold text-slate-500">
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                          Online maintenance intelligence
                        </div>
                      </div>
                    </div>
                    
                    {/* Header Controls */}
                    <div className="flex gap-2">
                      <button
                        className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-blue-700 cursor-pointer"
                        onClick={() => setIsMaximized((v) => !v)}
                        aria-label={isMaximized ? "Minimize panel" : "Maximize panel"}
                        title={isMaximized ? "Minimize Panel" : "Maximize Panel"}
                      >
                        {isMaximized ? <Minimize2 className="h-4.5 w-4.5" /> : <Maximize2 className="h-4.5 w-4.5" />}
                      </button>
                      <button
                        className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-blue-700 cursor-pointer"
                        onClick={() => setMessages(initialMessages)}
                        aria-label="Reset chat"
                        title="Reset Chat"
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>
                      <button
                        className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-950 cursor-pointer"
                        onClick={() => setOpen(false)}
                        aria-label="Close chat"
                        title="Close Chat"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <button
                    className="mt-4 flex w-full items-center justify-between rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3 text-left text-sm font-bold text-blue-800 transition hover:border-blue-200 hover:bg-blue-100 cursor-pointer"
                    onClick={handleReport}
                  >
                    <span className="flex items-center gap-3">
                      <ClipboardList className="h-4 w-4" />
                      Generate maintenance report
                    </span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </header>

                {/* Message Scroll Area */}
                <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto bg-[#F8FAFC] px-4 py-5">
                  {messages.map((message) => (
                    <div
                      key={message.id}
                      className={cn("flex gap-3", message.role === "user" ? "justify-end" : "justify-start")}
                    >
                      {message.role === "assistant" ? (
                        <div className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-blue-700 shadow-sm ring-1 ring-blue-100">
                          <Bot className="h-4 w-4" />
                        </div>
                      ) : null}
                      
                      <div
                        className={cn(
                          "max-w-[82%] px-4 py-3 text-sm font-medium leading-6 shadow-sm",
                          message.role === "user"
                            ? "rounded-2xl rounded-tr-md bg-blue-600 text-white"
                            : "rounded-2xl rounded-tl-md border border-slate-200 bg-white text-slate-700"
                        )}
                      >
                        {message.role === "assistant" ? parseMarkdown(message.text) : message.text}
                      </div>

                      {message.role === "user" ? (
                        <div className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-200 text-slate-600">
                          <UserRound className="h-4 w-4" />
                        </div>
                      ) : null}
                    </div>
                  ))}
                  
                  {typing ? (
                    <div className="flex gap-3">
                      <div className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-blue-700 shadow-sm ring-1 ring-blue-100">
                        <Bot className="h-4 w-4" />
                      </div>
                      <div className="rounded-2xl rounded-tl-md border border-slate-200 bg-white px-4 py-3 shadow-sm">
                        <div className="flex gap-1">
                          <span className="h-2 w-2 animate-bounce rounded-full bg-blue-500" />
                          <span className="h-2 w-2 animate-bounce rounded-full bg-blue-500 [animation-delay:120ms]" />
                          <span className="h-2 w-2 animate-bounce rounded-full bg-blue-500 [animation-delay:240ms]" />
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Footer and Input Box */}
                <footer className="border-t border-slate-200 bg-white p-4 shrink-0">
                  <div className="mb-3 grid grid-cols-2 gap-2">
                    {quickPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left text-xs font-bold text-slate-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                        onClick={() => submitQuestion(prompt)}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                  <form onSubmit={handleSubmit} className="flex items-center gap-2">
                    <label className="flex h-12 min-w-0 flex-1 items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 transition focus-within:border-blue-300 focus-within:bg-white focus-within:shadow-sm">
                      <Sparkles className="h-4 w-4 shrink-0 text-blue-600" />
                      <input
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        placeholder="Ask about machines, alerts, RUL..."
                        className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-slate-800 outline-none placeholder:text-slate-400"
                      />
                    </label>
                    <button
                      className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-blue-600 text-white shadow-[0_10px_24px_rgba(37,99,235,0.28)] transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                      disabled={!input.trim()}
                      aria-label="Send message"
                    >
                      <Send className="h-5 w-5" />
                    </button>
                  </form>
                  <p className="mt-2 text-center text-[11px] font-semibold text-slate-400">
                    Responses are generated from current dashboard data.
                  </p>
                </footer>
              </div>

              {/* Right Pane: AI Operations Telemetry Panel (Maximized Mode Only) */}
              {isMaximized ? (
                <div className="hidden md:flex md:flex-col md:w-[380px] border-l border-slate-100 bg-slate-50/50 p-5 overflow-y-auto shrink-0 select-none animate-in fade-in slide-in-from-right duration-300">
                  
                  <div className="flex items-center gap-2 border-b border-slate-200 pb-3 mb-4">
                    <Activity className="h-5 w-5 text-blue-600 animate-pulse" />
                    <h3 className="text-sm font-extrabold text-slate-900 tracking-tight">AI Operations Telemetry</h3>
                  </div>

                  {/* Live Equipment health Overview */}
                  <div className="mb-5">
                    <h4 className="text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-2.5">Live Equipment Status</h4>
                    <div className="space-y-2">
                      {livePredictions.map((pred) => {
                        const staticM = machines.find((sm) => sm.name.toLowerCase().includes(pred.machineType.replace("_", " ").toLowerCase()) || pred.machineId === sm.name);
                        const name = staticM?.name || pred.machineId;
                        const area = staticM?.area || "Production";
                        const scoreTone = pred.status === "Good" ? "bg-emerald-500" 
                                        : pred.status === "Warning" ? "bg-amber-500" 
                                        : "bg-rose-500";
                        return (
                          <div 
                            key={pred.machineId}
                            onClick={() => submitQuestion(`Explain health status for ${name}`)}
                            className="flex items-center justify-between rounded-xl border border-slate-200/60 bg-white p-2.5 shadow-sm transition hover:border-blue-300 hover:bg-blue-50/50 cursor-pointer"
                            title={`Query AI about ${name}`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={cn("h-2.5 w-2.5 rounded-full shrink-0", scoreTone)} />
                              <span className="text-xs font-bold text-slate-800 truncate">{name}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-semibold text-slate-400">{area}</span>
                              <span className="text-xs font-black text-slate-900 bg-slate-100 px-2 py-0.5 rounded-md">{pred.health}%</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Active Priority Alerts */}
                  <div className="mb-5">
                    <h4 className="text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-2.5">Active Priority Alerts</h4>
                    <div className="space-y-2">
                      {(() => {
                        const liveAlerts = livePredictions.flatMap((p) => {
                          const staticM = machines.find((sm) => sm.name.toLowerCase().includes(p.machineType.replace("_", " ").toLowerCase()) || p.machineId === sm.name);
                          const machineName = staticM?.name || p.machineId;
                          return p.alerts.map((alertText) => ({
                            id: `${p.machineId}-${alertText}`,
                            machine: machineName,
                            severity: p.status,
                            description: alertText,
                          }));
                        }).filter(a => a.severity !== "Good");

                        if (liveAlerts.length === 0) {
                          return (
                            <div className="rounded-xl border border-slate-100 bg-white p-3 text-center text-xs font-semibold text-slate-400 shadow-sm">
                              No active priority alerts.
                            </div>
                          );
                        }

                        return liveAlerts.slice(0, 3).map((a) => (
                          <div
                            key={a.id}
                            onClick={() => submitQuestion(`What caused the alert on ${a.machine}: ${a.description}?`)}
                            className={cn(
                              "rounded-xl border p-2.5 transition cursor-pointer",
                              a.severity === "Critical" 
                                ? "border-rose-100 bg-rose-50/50 hover:bg-rose-50" 
                                : "border-amber-100 bg-amber-50/40 hover:bg-amber-50"
                            )}
                            title={`Query AI about alert on ${a.machine}`}
                          >
                            <div className="flex items-start gap-2">
                              <AlertTriangle className={cn("h-4 w-4 shrink-0 mt-0.5", a.severity === "Critical" ? "text-rose-500" : "text-amber-500")} />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-extrabold text-slate-950">{a.machine}</span>
                                  <span className={cn(
                                    "text-[9px] font-extrabold uppercase tracking-wider px-1 rounded",
                                    a.severity === "Critical" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"
                                  )}>{a.severity}</span>
                                </div>
                                <p className="mt-1 text-[11px] font-medium leading-4 text-slate-600 line-clamp-2">{a.description}</p>
                              </div>
                            </div>
                          </div>
                        ));
                      })()}
                    </div>
                  </div>

                  {/* AI failure code forecasts */}
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-2.5">AI Failure Forecasts</h4>
                    <div className="space-y-2">
                      {(() => {
                        const liveForecasts = livePredictions.map(p => {
                          const staticM = machines.find((sm) => sm.name.toLowerCase().includes(p.machineType.replace("_", " ").toLowerCase()) || p.machineId === sm.name);
                          const machineName = staticM?.name || p.machineId;
                          const staticForecast = failurePredictions.find(f => f.machine === machineName);
                          return {
                            machine: machineName,
                            code: staticForecast?.code || "ML-XX",
                            confidence: p.confidence,
                            eta: `${p.rul.toFixed(1)} Hours`,
                            status: p.status
                          };
                        }).filter(f => f.status !== "Good");

                        const forecastsToShow = liveForecasts.length > 0 ? liveForecasts.slice(0, 2) : failurePredictions.slice(0, 2).map(fp => {
                          const p = livePredictions.find(lp => {
                            const staticM = machines.find((sm) => sm.name.toLowerCase().includes(lp.machineType.replace("_", " ").toLowerCase()) || lp.machineId === sm.name);
                            return staticM?.name === fp.machine;
                          });
                          return {
                            machine: fp.machine,
                            code: fp.code,
                            confidence: p ? p.confidence : fp.confidence,
                            eta: p ? `${p.rul.toFixed(1)} Hours` : fp.eta,
                            status: p ? p.status : "Warning"
                          };
                        });

                        return forecastsToShow.map((fp) => (
                          <div 
                            key={fp.machine}
                            onClick={() => submitQuestion(`Give me the RUL details and failure forecast for ${fp.machine}`)}
                            className="rounded-xl border border-blue-100 bg-blue-50/40 p-2.5 transition hover:bg-blue-50 cursor-pointer"
                            title={`Query AI about failure code on ${fp.machine}`}
                          >
                            <div className="flex justify-between items-start">
                              <div>
                                <div className="text-xs font-extrabold text-slate-950">{fp.machine}</div>
                                <div className="text-[10px] font-semibold text-slate-500 mt-0.5">Failure Code: <span className="font-bold text-slate-800">{fp.code}</span></div>
                              </div>
                              <div className="text-right">
                                <span className="text-[10px] font-black text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded">{fp.confidence}% conf</span>
                                <div className="text-[9px] font-bold text-slate-400 mt-1">ETA: {fp.eta}</div>
                              </div>
                            </div>
                          </div>
                        ));
                      })()}
                    </div>
                  </div>

                </div>
              ) : null}

            </div>
          </motion.section>
        ) : null}
      </AnimatePresence>

      <div className="flex justify-end">
        <motion.button
          className="group flex min-h-[64px] items-center gap-3 rounded-full border border-blue-200 bg-white px-3 py-2 text-slate-950 shadow-[0_18px_45px_rgba(37,99,235,0.25)] ring-4 ring-white/95 transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-[0_24px_60px_rgba(37,99,235,0.32)] focus:outline-none focus:ring-4 focus:ring-blue-200 sm:min-w-[228px] sm:px-4 cursor-pointer"
          animate={open ? { y: 0 } : { y: [0, -3, 0] }}
          transition={open ? { duration: 0.2 } : { duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
          whileTap={{ scale: 0.97 }}
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? "Close CubeAI Copilot" : "Open CubeAI Copilot"}
          aria-expanded={open}
        >
          <span className="relative grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#4B7CFF] to-[#2755E8] text-white shadow-[0_12px_28px_rgba(37,99,235,0.34)]">
            <MessageCircle className="h-6 w-6" strokeWidth={2.2} />
            {!open ? <span className="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full bg-emerald-400 ring-2 ring-white" /> : null}
          </span>
          <span className="hidden text-left sm:block">
            <span className="block text-sm font-extrabold leading-4 text-slate-950">CubeAI Copilot</span>
            <span className="mt-1 block text-xs font-semibold text-slate-500">Maintenance assistant</span>
          </span>
        </motion.button>
      </div>
    </div>
  );
}
