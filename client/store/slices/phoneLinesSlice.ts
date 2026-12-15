import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import axios from "axios";
import type { RootState } from "../index";
import type {
  ListPhoneLinesResponse,
  PhoneLineWithDetails,
  PhoneLineResponse,
  UpdatePhoneLineRequest,
  UpdatePhoneLineMembersRequest,
  ConnectPhoneLineResponse,
  PhoneLineGreetingKind,
} from "@shared/api";

const auth = (getState: () => unknown) => ({
  Authorization: `Bearer ${(getState() as RootState).brokerAuth.sessionToken}`,
});
const errMsg = (error: any, fallback: string) =>
  error?.response?.data?.error || error?.message || fallback;

// ── Thunks ───────────────────────────────────────────────────────────────────

export const fetchPhoneLines = createAsyncThunk<
  ListPhoneLinesResponse,
  void,
  { rejectValue: string }
>("phoneLines/fetch", async (_, { getState, rejectWithValue }) => {
  try {
    const { data } = await axios.get<ListPhoneLinesResponse>(
      "/api/voice/phone-lines",
      { headers: auth(getState) },
    );
    return data;
  } catch (error) {
    return rejectWithValue(errMsg(error, "Failed to load phone lines"));
  }
});

export const updatePhoneLine = createAsyncThunk<
  PhoneLineResponse,
  { id: number; patch: UpdatePhoneLineRequest },
  { rejectValue: string }
>("phoneLines/update", async ({ id, patch }, { getState, rejectWithValue }) => {
  try {
    const { data } = await axios.put<PhoneLineResponse>(
      `/api/voice/phone-lines/${id}`,
      patch,
      { headers: auth(getState) },
    );
    return data;
  } catch (error) {
    return rejectWithValue(errMsg(error, "Failed to save line settings"));
  }
});

export const updatePhoneLineMembers = createAsyncThunk<
  { success: boolean; count: number },
  { id: number; body: UpdatePhoneLineMembersRequest },
  { rejectValue: string }
>(
  "phoneLines/updateMembers",
  async ({ id, body }, { getState, dispatch, rejectWithValue }) => {
    try {
      const { data } = await axios.put(
        `/api/voice/phone-lines/${id}/members`,
        body,
        { headers: auth(getState) },
      );
      dispatch(fetchPhoneLines());
      return data;
    } catch (error) {
      return rejectWithValue(errMsg(error, "Failed to save ring group"));
    }
  },
);

export const connectPhoneLine = createAsyncThunk<
  ConnectPhoneLineResponse,
  { id: number; takeOver?: boolean },
  { rejectValue: ConnectPhoneLineResponse }
>(
  "phoneLines/connect",
  async ({ id, takeOver }, { getState, dispatch, rejectWithValue }) => {
    try {
      const { data } = await axios.post<ConnectPhoneLineResponse>(
        `/api/voice/phone-lines/${id}/connect`,
        { take_over: !!takeOver },
        { headers: auth(getState) },
      );
      dispatch(fetchPhoneLines());
      return data;
    } catch (error: any) {
      return rejectWithValue(
        error?.response?.data ?? {
          success: false,
          error: errMsg(error, "Failed to connect number"),
        },
      );
    }
  },
);

export const uploadLineGreeting = createAsyncThunk<
  PhoneLineResponse,
  { id: number; kind: PhoneLineGreetingKind; file: Blob; filename: string },
  { rejectValue: string }
>(
  "phoneLines/uploadGreeting",
  async ({ id, kind, file, filename }, { getState, rejectWithValue }) => {
    try {
      const form = new FormData();
      form.append("file", file, filename);
      const { data } = await axios.post<PhoneLineResponse>(
        `/api/voice/phone-lines/${id}/greeting?kind=${kind}`,
        form,
        { headers: auth(getState) },
      );
      return data;
    } catch (error) {
      return rejectWithValue(errMsg(error, "Failed to upload greeting"));
    }
  },
);

export const deleteLineGreeting = createAsyncThunk<
  PhoneLineResponse,
  { id: number; kind: PhoneLineGreetingKind },
  { rejectValue: string }
>(
  "phoneLines/deleteGreeting",
  async ({ id, kind }, { getState, rejectWithValue }) => {
    try {
      const { data } = await axios.delete<PhoneLineResponse>(
        `/api/voice/phone-lines/${id}/greeting?kind=${kind}`,
        { headers: auth(getState) },
      );
      return data;
    } catch (error) {
      return rejectWithValue(errMsg(error, "Failed to remove greeting"));
    }
  },
);

export const markVoicemailHeard = createAsyncThunk<
  { commId: number },
  number,
  { rejectValue: string }
>("phoneLines/markHeard", async (commId, { getState, rejectWithValue }) => {
  try {
    await axios.post(
      `/api/voice/voicemails/${commId}/heard`,
      {},
      { headers: auth(getState) },
    );
    return { commId };
  } catch (error) {
    return rejectWithValue(errMsg(error, "Failed to mark voicemail heard"));
  }
});

export const retranscribeVoicemail = createAsyncThunk<
  { success: boolean; transcript_status: string },
  number,
  { rejectValue: string }
>(
  "phoneLines/retranscribe",
  async (commId, { getState, rejectWithValue }) => {
    try {
      const { data } = await axios.post(
        `/api/voice/voicemails/${commId}/retranscribe`,
        {},
        { headers: auth(getState) },
      );
      return data;
    } catch (error) {
      return rejectWithValue(errMsg(error, "Failed to retry transcription"));
    }
  },
);

export interface RecordingLink {
  url: string;
  download_url: string;
  expires_at: string;
}

/**
 * Short-lived, recording-scoped URL for <audio>/download (the session token
 * never goes into a URL). Cached per CallSid until ~1 minute before expiry.
 */
export const fetchRecordingLink = createAsyncThunk<
  { callSid: string; link: RecordingLink },
  string,
  { rejectValue: string }
>(
  "phoneLines/recordingLink",
  async (callSid, { getState, rejectWithValue }) => {
    try {
      const { data } = await axios.get<RecordingLink & { success: boolean }>(
        `/api/voice/recording/${encodeURIComponent(callSid)}/link`,
        { headers: auth(getState) },
      );
      return {
        callSid,
        link: {
          url: data.url,
          download_url: data.download_url,
          expires_at: data.expires_at,
        },
      };
    } catch (error) {
      return rejectWithValue(errMsg(error, "Recording unavailable"));
    }
  },
  {
    condition: (callSid, { getState }) => {
      const st = (getState() as RootState).phoneLines;
      if (st.recordingLinkLoading[callSid]) return false;
      const cached = st.recordingLinks[callSid];
      return !cached || new Date(cached.expires_at).getTime() - Date.now() < 60_000;
    },
  },
);

// ── Slice ────────────────────────────────────────────────────────────────────

interface PhoneLinesState {
  lines: PhoneLineWithDetails[];
  brokers: ListPhoneLinesResponse["brokers"];
  setup: ListPhoneLinesResponse["setup"] | null;
  expectedWebhooks: ListPhoneLinesResponse["expected_webhooks"] | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  /** Voicemails marked heard in this session (optimistic UI) */
  heardIds: number[];
  recordingLinks: Record<string, RecordingLink>;
  recordingLinkLoading: Record<string, boolean>;
  recordingLinkErrors: Record<string, string>;
}

const initialState: PhoneLinesState = {
  lines: [],
  brokers: [],
  setup: null,
  expectedWebhooks: null,
  loading: false,
  saving: false,
  error: null,
  heardIds: [],
  recordingLinks: {},
  recordingLinkLoading: {},
  recordingLinkErrors: {},
};

/** Merge a returned line (settings only) into the detailed list. */
function mergeLine(state: PhoneLinesState, res: PhoneLineResponse) {
  if (!res.line) return;
  const i = state.lines.findIndex((l) => l.id === res.line!.id);
  if (i >= 0) state.lines[i] = { ...state.lines[i], ...res.line };
}

const phoneLinesSlice = createSlice({
  name: "phoneLines",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchPhoneLines.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchPhoneLines.fulfilled, (s, a) => {
        s.loading = false;
        s.lines = a.payload.lines;
        s.brokers = a.payload.brokers;
        s.setup = a.payload.setup;
        s.expectedWebhooks = a.payload.expected_webhooks;
      })
      .addCase(fetchPhoneLines.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload ?? "Failed to load phone lines";
      })
      .addCase(updatePhoneLine.pending, (s) => {
        s.saving = true;
      })
      .addCase(updatePhoneLine.fulfilled, (s, a) => {
        s.saving = false;
        mergeLine(s, a.payload);
      })
      .addCase(updatePhoneLine.rejected, (s) => {
        s.saving = false;
      })
      .addCase(uploadLineGreeting.fulfilled, (s, a) => mergeLine(s, a.payload))
      .addCase(deleteLineGreeting.fulfilled, (s, a) => mergeLine(s, a.payload))
      .addCase(updatePhoneLineMembers.pending, (s) => {
        s.saving = true;
      })
      .addCase(updatePhoneLineMembers.fulfilled, (s) => {
        s.saving = false;
      })
      .addCase(updatePhoneLineMembers.rejected, (s) => {
        s.saving = false;
      })
      .addCase(markVoicemailHeard.pending, (s, a) => {
        if (!s.heardIds.includes(a.meta.arg)) s.heardIds.push(a.meta.arg);
      })
      // Roll back the optimistic "heard" so the New badge comes back.
      .addCase(markVoicemailHeard.rejected, (s, a) => {
        s.heardIds = s.heardIds.filter((id) => id !== a.meta.arg);
      })
      .addCase(fetchRecordingLink.pending, (s, a) => {
        s.recordingLinkLoading[a.meta.arg] = true;
        delete s.recordingLinkErrors[a.meta.arg];
      })
      .addCase(fetchRecordingLink.fulfilled, (s, a) => {
        delete s.recordingLinkLoading[a.payload.callSid];
        s.recordingLinks[a.payload.callSid] = a.payload.link;
      })
      .addCase(fetchRecordingLink.rejected, (s, a) => {
        delete s.recordingLinkLoading[a.meta.arg];
        if (a.meta.condition) return;
        s.recordingLinkErrors[a.meta.arg] = a.payload || "Recording unavailable";
      });
  },
});

export default phoneLinesSlice.reducer;
