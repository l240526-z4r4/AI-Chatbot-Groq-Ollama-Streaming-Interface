import { useState, useRef, useEffect } from "react";
import "./App.css";

const GROQ_MODEL = "llama-3.3-70b-versatile";
const DEFAULT_OLLAMA_URL = "http://localhost:11434";
const DEFAULT_OLLAMA_MODEL = "phi4-mini";

export default function App() {
  const [groqKey, setGroqKey] = useState(() => localStorage.getItem("groqKey") || "");
  const [ollamaUrl, setOllamaUrl] = useState(
    () => localStorage.getItem("ollamaUrl") || DEFAULT_OLLAMA_URL
  );
  const [ollamaModel, setOllamaModel] = useState(
    () => localStorage.getItem("ollamaModel") || DEFAULT_OLLAMA_MODEL
  );
  const [showSetup, setShowSetup] = useState(!groqKey);

  const [provider, setProvider] = useState("groq");
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function saveSetup(e) {
    e.preventDefault();
    localStorage.setItem("groqKey", groqKey);
    localStorage.setItem("ollamaUrl", ollamaUrl);
    localStorage.setItem("ollamaModel", ollamaModel);
    setShowSetup(false);
  }

  async function sendMessage() {
    if (!input.trim() || isStreaming) return;

    setError("");
    const userMessage = { role: "user", content: input };
    const history = [...messages, userMessage];
    setMessages([...history, { role: "assistant", content: "" }]);
    setInput("");
    setIsStreaming(true);

    try {
      if (provider === "groq") {
        await streamFromGroq(history);
      } else {
        await streamFromOllama(history);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setIsStreaming(false);
    }
  }

  function appendToLastMessage(text) {
    setMessages((prev) => {
      const updated = [...prev];
      updated[updated.length - 1] = {
        role: "assistant",
        content: updated[updated.length - 1].content + text,
      };
      return updated;
    });
  }

  async function streamFromGroq(history) {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${groqKey}`,
      },
      body: JSON.stringify({ model: GROQ_MODEL, messages: history, stream: true }),
    });

    if (!response.ok || !response.body) {
      const text = await response.text();
      throw new Error(`Groq error (${response.status}): ${text}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split("\n");
      buffer = lines.pop();

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.slice(5).trim();
        if (data === "[DONE]") return;

        try {
          const json = JSON.parse(data);
          const token = json.choices?.[0]?.delta?.content;
          if (token) appendToLastMessage(token);
        } catch {
          // partial chunk, wait for more
        }
      }
    }
  }

  async function streamFromOllama(history) {
    const response = await fetch(`${ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: ollamaModel, messages: history, stream: true }),
    });

    if (!response.ok || !response.body) {
      const text = await response.text();
      throw new Error(`Ollama error (${response.status}): ${text}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split("\n");
      buffer = lines.pop();

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const json = JSON.parse(line);
          const token = json.message?.content;
          if (token) appendToLastMessage(token);
          if (json.done) return;
        } catch {
          // partial chunk, wait for more
        }
      }
    }
  }

  function handleKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  if (showSetup) {
    return (
      <div className="setup-screen">
        <form className="setup-card" onSubmit={saveSetup}>
          <h1>Chatbot Setup</h1>
          <label>
            Groq API Key
            <input
              type="password"
              value={groqKey}
              onChange={(e) => setGroqKey(e.target.value)}
              placeholder="gsk_..."
              required
            />
          </label>
          <label>
            Ollama URL
            <input
              type="text"
              value={ollamaUrl}
              onChange={(e) => setOllamaUrl(e.target.value)}
            />
          </label>
          <label>
            Ollama Model
            <input
              type="text"
              value={ollamaModel}
              onChange={(e) => setOllamaModel(e.target.value)}
            />
          </label>
          <button type="submit">Start Chatting</button>
        </form>
      </div>
    );
  }

  return (
    <div className="chat-app">
      <header className="chat-header">
        <h1>Chatbot</h1>
        <div className="header-actions">
          <select value={provider} onChange={(e) => setProvider(e.target.value)}>
            <option value="groq">Groq (cloud)</option>
            <option value="ollama">Ollama · {ollamaModel} (local)</option>
          </select>
          <button className="settings-btn" onClick={() => setShowSetup(true)}>
            Settings
          </button>
        </div>
      </header>

      <div className="chat-window">
        {messages.length === 0 && (
          <p className="empty-state">Send a message to start chatting.</p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`message-row ${m.role}`}>
            {m.role === "assistant" && <BotIcon />}
            <div className={`bubble ${m.role}`}>
              <span className="role-label">{m.role === "user" ? "You" : "Bot"}</span>
              <p>
                {m.content}
                {m.role === "assistant" && isStreaming && i === messages.length - 1
                  ? "▍"
                  : ""}
              </p>
            </div>
            {m.role === "user" && <UserIcon />}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {error && <p className="error-banner">{error}</p>}

      <div className="chat-input">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type a message..."
          rows={2}
          disabled={isStreaming}
        />
        <button onClick={sendMessage} disabled={isStreaming || !input.trim()}>
          {isStreaming ? "..." : "Send"}
        </button>
      </div>
    </div>
  );
}

function UserIcon() {
  return (
    <div className="avatar avatar-user">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
        <circle cx="12" cy="8" r="4" fill="currentColor" />
        <path
          d="M4 20c0-4.4 3.6-8 8-8s8 3.6 8 8"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    </div>
  );
}

function BotIcon() {
  return (
    <div className="avatar avatar-bot">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
        <rect x="4" y="8" width="16" height="12" rx="3" fill="currentColor" />
        <rect x="9" y="2" width="2" height="4" fill="currentColor" />
        <circle cx="9" cy="14" r="1.5" fill="#0d0b14" />
        <circle cx="15" cy="14" r="1.5" fill="#0d0b14" />
        <rect x="2" y="12" width="2" height="4" rx="1" fill="currentColor" />
        <rect x="20" y="12" width="2" height="4" rx="1" fill="currentColor" />
      </svg>
    </div>
  );
}