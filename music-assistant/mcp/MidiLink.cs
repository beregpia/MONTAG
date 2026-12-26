// Diagnostics only. Exactly two named loopMIDI ports; only CC119 messages on
// channel 16; receives CC118 echoes. No Cubase commands, notes or project data.
using System;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;

public sealed class MontagMidiLinkResult {
    public string status { get; set; }
    public string detail { get; set; }
    public bool repliesMatched { get; set; }
    public int midiShortMessagesReceived { get; set; }
    public int probeRepliesReceived { get; set; }
    public int expectedRepliesMatched { get; set; }
    public bool trackListAvailable { get { return false; } }
}
public static class MontagMidiLink {
    const string InputPort = "MONTAG From Cubase";
    const string OutputPort = "MONTAG To Cubase";
    const uint CallbackFunction = 0x00030000;
    const uint MimData = 0x3C3;
    const uint Status = 0xBF, RequestCc = 119, ReplyCc = 118;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct InCaps {
        public ushort manufacturer, product; public uint version;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string name;
        public uint support;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct OutCaps {
        public ushort manufacturer, product; public uint version;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string name;
        public ushort technology, voices, notes, channelMask; public uint support;
    }
    delegate void MidiInCallback(IntPtr handle, uint message, IntPtr instance, IntPtr data, IntPtr timestamp);
    [DllImport("winmm.dll")] static extern uint midiInGetNumDevs();
    [DllImport("winmm.dll")] static extern uint midiOutGetNumDevs();
    [DllImport("winmm.dll", CharSet=CharSet.Unicode, ExactSpelling=true, EntryPoint="midiInGetDevCapsW")]
    static extern uint midiInGetDevCaps(UIntPtr id, out InCaps caps, uint size);
    [DllImport("winmm.dll", CharSet=CharSet.Unicode, ExactSpelling=true, EntryPoint="midiOutGetDevCapsW")]
    static extern uint midiOutGetDevCaps(UIntPtr id, out OutCaps caps, uint size);
    [DllImport("winmm.dll")] static extern uint midiInOpen(out IntPtr handle, uint id, MidiInCallback callback, IntPtr instance, uint flags);
    [DllImport("winmm.dll")] static extern uint midiInStart(IntPtr handle);
    [DllImport("winmm.dll")] static extern uint midiInStop(IntPtr handle);
    [DllImport("winmm.dll")] static extern uint midiInReset(IntPtr handle);
    [DllImport("winmm.dll")] static extern uint midiInClose(IntPtr handle);
    [DllImport("winmm.dll")] static extern uint midiOutOpen(out IntPtr handle, uint id, IntPtr callback, IntPtr instance, uint flags);
    [DllImport("winmm.dll")] static extern uint midiOutShortMsg(IntPtr handle, uint message);
    [DllImport("winmm.dll")] static extern uint midiOutClose(IntPtr handle);

    static MontagMidiLinkResult Result(string status, string detail, bool matched) {
        return new MontagMidiLinkResult { status = status, detail = detail, repliesMatched = matched };
    }
    static int FindInput() {
        for (uint i = 0; i < midiInGetNumDevs(); i++) {
            InCaps caps;
            if (midiInGetDevCaps(new UIntPtr(i), out caps, (uint)Marshal.SizeOf(typeof(InCaps))) == 0 &&
                String.Equals(caps.name, InputPort, StringComparison.OrdinalIgnoreCase)) return (int)i;
        }
        return -1;
    }
    static int FindOutput() {
        for (uint i = 0; i < midiOutGetNumDevs(); i++) {
            OutCaps caps;
            if (midiOutGetDevCaps(new UIntPtr(i), out caps, (uint)Marshal.SizeOf(typeof(OutCaps))) == 0 &&
                String.Equals(caps.name, OutputPort, StringComparison.OrdinalIgnoreCase)) return (int)i;
        }
        return -1;
    }
    static uint Pack(uint cc, uint value) { return Status | (cc << 8) | (value << 16); }
    public static MontagMidiLinkResult Probe() {
        int inIndex = FindInput(), outIndex = FindOutput();
        if (inIndex < 0 || outIndex < 0) return Result("ports_missing", "Один или оба порта MONTAG не найдены. Проверьте loopMIDI.", false);
        byte[] random = new byte[2];
        using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(random);
        int first = 1 + random[0] % 126;
        int second = 1 + random[1] % 126;
        if (second == first) second = first == 126 ? 1 : first + 1;
        int phase = 0, shortMessages = 0, probeReplies = 0;
        object gate = new object();
        IntPtr inHandle = IntPtr.Zero, outHandle = IntPtr.Zero;
        MidiInCallback callback = null;
        using (var firstReceived = new ManualResetEvent(false))
        using (var complete = new ManualResetEvent(false)) {
            callback = delegate(IntPtr h, uint message, IntPtr instance, IntPtr data, IntPtr time) {
                if (message != MimData) return;
                Interlocked.Increment(ref shortMessages);
                uint packed = unchecked((uint)data.ToInt64());
                if ((packed & 255) != Status || ((packed >> 8) & 255) != ReplyCc) return;
                Interlocked.Increment(ref probeReplies);
                int value = (int)((packed >> 16) & 255);
                lock (gate) {
                    if (phase == 0 && value == first) { phase = 1; firstReceived.Set(); }
                    else if (phase == 1 && value == second) { phase = 2; complete.Set(); }
                }
            };
            try {
                uint code = midiInOpen(out inHandle, (uint)inIndex, callback, IntPtr.Zero, CallbackFunction);
                if (code != 0) return Result("input_open_failed", "Не удалось открыть обратный порт MIDI (код " + code + ").", false);
                code = midiOutOpen(out outHandle, (uint)outIndex, IntPtr.Zero, IntPtr.Zero, 0);
                if (code != 0) return Result("output_open_failed", "Не удалось открыть командный порт MIDI (код " + code + ").", false);
                code = midiInStart(inHandle);
                if (code != 0) return Result("input_start_failed", "Не удалось запустить приём MIDI (код " + code + ").", false);
                // Separate messages and wait for the first reply to avoid back-to-back value coalescing.
                code = midiOutShortMsg(outHandle, Pack(RequestCc, 0));
                if (code != 0) return Result("send_failed", "Не удалось отправить сброс MIDI (код " + code + ").", false);
                Thread.Sleep(120);
                code = midiOutShortMsg(outHandle, Pack(RequestCc, (uint)first));
                if (code != 0) return Result("send_failed", "Не удалось отправить первый MIDI запрос (код " + code + ").", false);
                bool gotFirst = firstReceived.WaitOne(1800);
                bool gotBoth = false;
                if (gotFirst) {
                    code = midiOutShortMsg(outHandle, Pack(RequestCc, (uint)second));
                    if (code != 0) return Result("send_failed", "Не удалось отправить второй MIDI запрос (код " + code + ").", false);
                    gotBoth = complete.WaitOne(1800);
                }
                int matched;
                lock (gate) { matched = phase; }
                return new MontagMidiLinkResult {
                    status = gotBoth ? "matching_replies" : "no_reply",
                    detail = gotBoth ? "Получены два совпадающих ответа. Это не проверка дорожек и не защита от подмены другой локальной программой." : "Два ожидаемых ответа не получены; счётчики показывают принятые сообщения и частичный результат.",
                    repliesMatched = gotBoth,
                    midiShortMessagesReceived = Interlocked.CompareExchange(ref shortMessages, 0, 0),
                    probeRepliesReceived = Interlocked.CompareExchange(ref probeReplies, 0, 0),
                    expectedRepliesMatched = matched
                };
            } finally {
                if (inHandle != IntPtr.Zero) { midiInStop(inHandle); midiInReset(inHandle); midiInClose(inHandle); }
                if (outHandle != IntPtr.Zero) midiOutClose(outHandle);
                GC.KeepAlive(callback);
            }
        }
    }
}
