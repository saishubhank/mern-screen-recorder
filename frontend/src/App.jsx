import React, { useEffect, useRef, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000";

export default function App() {
  const [recording, setRecording] = useState(false);
  const [time, setTime] = useState(0);
  const [blob, setBlob] = useState(null);
  const [blobUrl, setBlobUrl] = useState("");
  const [videos, setVideos] = useState([]);
  const [msg, setMsg] = useState("");

  const mediaRecorderRef = useRef(null);
  const displayStreamRef = useRef(null);
  const micStreamRef = useRef(null);
  const timerRef = useRef(null);
  const chunksRef = useRef([]);
  const previewRef = useRef(null);

  // load recordings
  const loadVideos = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/recordings`);
      const data = await res.json();
      setVideos(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error(err);
      setMsg("Failed to load recordings.");
    }
  };

  useEffect(() => {
    loadVideos();
  }, []);

  const chooseMime = () => {
    if (typeof MediaRecorder === "undefined") return undefined;
    if (MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")) return "video/webm;codecs=vp9,opus";
    if (MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")) return "video/webm;codecs=vp8,opus";
    if (MediaRecorder.isTypeSupported("video/webm")) return "video/webm";
    return undefined;
  };

  const startRecording = async () => {
    setMsg("");
    setBlob(null);
    setBlobUrl("");
    chunksRef.current = [];

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: false
      });

      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false
      });

      displayStreamRef.current = displayStream;
      micStreamRef.current = micStream;

      const combined = new MediaStream([
        ...displayStream.getVideoTracks(),
        ...micStream.getAudioTracks()
      ]);

      const mimeType = chooseMime();
      const options = mimeType ? { mimeType } : undefined;
      const mr = new MediaRecorder(combined, options);
      mediaRecorderRef.current = mr;

      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      mr.onstop = () => {
        const recordedBlob = new Blob(chunksRef.current, { type: "video/webm" });
        setBlob(recordedBlob);
        const url = URL.createObjectURL(recordedBlob);
        setBlobUrl(url);
        if (previewRef.current) previewRef.current.src = url;
        cleanupStreams();
      };

      mr.start();
      setRecording(true);
      setTime(0);

      timerRef.current = setInterval(() => {
        setTime((t) => {
          if (t + 1 >= 180) stopRecording();
          return t + 1;
        });
      }, 1000);
    } catch (err) {
      console.error(err);
      setMsg("Failed to start recording. Allow screen and mic access.");
      cleanupStreams();
    }
  };

  const stopRecording = () => {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
    } catch (err) {
      console.warn("Error stopping recorder", err);
    }
    setRecording(false);
    clearInterval(timerRef.current);
  };

  const cleanupStreams = () => {
    [displayStreamRef.current, micStreamRef.current].forEach((s) => {
      if (s) s.getTracks().forEach((t) => t.stop());
    });
    displayStreamRef.current = null;
    micStreamRef.current = null;
  };

  const downloadRecording = () => {
    if (!blob) return;
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = `recording_${Date.now()}.webm`;
    a.click();
  };

  const uploadRecording = async () => {
    if (!blob) {
      setMsg("No recording to upload.");
      return;
    }
    try {
      const fd = new FormData();
      fd.append("video", blob, `recording_${Date.now()}.webm`);
      const res = await fetch(`${API_BASE}/api/recordings`, {
        method: "POST",
        body: fd
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || "Upload failed");
      setMsg("Upload successful!");
      await loadVideos();
      setBlob(null);
      setBlobUrl("");
      setTimeout(() => setMsg(""), 2500);
    } catch (err) {
      console.error(err);
      setMsg("Upload failed.");
    }
  };

  const formatTime = (s) => {
    const mm = String(Math.floor(s / 60)).padStart(2, "0");
    const ss = String(s % 60).padStart(2, "0");
    return `${mm}:${ss}`;
  };

  return (
    <div style={{ maxWidth: 960, margin: "24px auto", padding: 16 }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1>Screen Recorder</h1>
        <div style={{ fontSize: 14, color: recording ? "#ff6b6b" : "#8bd18b" }}>{recording ? "Recording…" : "Idle"}</div>
      </header>

      <div style={{ display: "flex", gap: 8, alignItems: "center", margin: "16px 0" }}>
        {!recording ? (
          <button onClick={startRecording} style={{ background: "#0ea5a6", color: "#022b3a" }}>Start Recording</button>
        ) : (
          <button onClick={stopRecording} style={{ background: "#ff6b6b", color: "white" }}>Stop</button>
        )}
        <div style={{ fontFamily: "monospace" }}>{formatTime(time)} / 03:00</div>
        {blob && (
          <>
            <button onClick={downloadRecording}>Download .webm</button>
            <button onClick={uploadRecording} style={{ background: "#6366f1", color: "white" }}>Upload</button>
          </>
        )}
      </div>

      {msg && <div style={{ marginBottom: 12, color: "#ffd1d1" }}>{msg}</div>}

      <section style={{ marginBottom: 24 }}>
        <h2>Preview</h2>
        <video ref={previewRef} controls style={{ width: "100%", background: "#000", borderRadius: 8 }} />
      </section>

      <section>
        <h2>Uploaded Recordings</h2>
        <div style={{ display: "grid", gap: 12 }}>
          {videos.length === 0 && <div>No uploads yet.</div>}
          {videos.map((v) => (
            <div key={v.id} style={{ padding: 12, background: "#071127", borderRadius: 8 }}>
              <div style={{ fontSize: 14 }}>{v.filename}</div>
              <div style={{ fontSize: 12, color: "#9aa4b2" }}>
                {(v.filesize / (1024 * 1024)).toFixed(2)} MB • {new Date(v.createdAt).toLocaleString()}
              </div>
              <video
                controls
                style={{ width: "100%", marginTop: 8 }}
                src={`${API_BASE}/api/recordings/${v.id}`}
              />
            </div>
          ))}
        </div>
      </section>

      <footer style={{ marginTop: 24, fontSize: 12, color: "#9aa4b2" }}>
        Backend URL: <code>{API_BASE}</code>
      </footer>
    </div>
  );
}
