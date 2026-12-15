import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import axios from "axios";
import type { RootState } from "../index";
import type {
  GetConversationThreadsResponse,
  GetConversationMessagesResponse,
  SendMessageResponse,
  UpdateConversationResponse,
  GetConversationTemplatesResponse,
  GetConversationStatsResponse,
  GetCallHistoryResponse,
  ConversationThread,
  Communication,
  ConversationTemplate,
  ConversationStats,
  CallRecord,
  SendMessageRequest,
  UpdateConversationRequest,
  ConversationMailbox,
  GetConversationMailboxesResponse,
  ConnectOffice365MailboxResponse,
  SyncConversationMailboxResponse,
  AssignConversationMailboxResponse,
} from "@shared/api";

interface ConversationsState {
  // Thread management
  threads: ConversationThread[];
  /** requestId of the newest fetchConversationThreads — older responses are dropped. */
  latestThreadsRequestId: string | null;
  isLoadingMoreThreads: boolean;
  currentThread: ConversationThread | null;
  messages: Communication[];
  templates: ConversationTemplate[];
  stats: ConversationStats | null;
  mailboxes: ConversationMailbox[];

  // UI state
  isLoadingThreads: boolean;
  isLoadingMessages: boolean;
  isLoadingTemplates: boolean;
  isLoadingStats: boolean;
  isSendingMessage: boolean;
  isLoadingMailboxes: boolean;
  isConnectingMailbox: boolean;
  isSyncingMailbox: boolean;
  isAssigningMailbox: boolean;

  // Filters and pagination
  threadsFilters: {
    status: string;
    priority: string;
    search: string;
    page: number;
    limit: number;
  };

  messagesFilters: {
    page: number;
    limit: number;
  };

  // Pagination
  threadsPagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };

  messagesPagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };

  // Call history
  callHistory: CallRecord[];
  isLoadingCallHistory: boolean;
  callHistoryPagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };

  // Error handling
  error: string | null;
  isDeletingMessageId: number | string | null;
}

const initialState: ConversationsState = {
  threads: [],
  currentThread: null,
  messages: [],
  templates: [],
  stats: null,
  mailboxes: [],

  isLoadingThreads: false,
  isLoadingMessages: false,
  isLoadingTemplates: false,
  isLoadingStats: false,
  isSendingMessage: false,
  isLoadingMailboxes: false,
  isConnectingMailbox: false,
  isSyncingMailbox: false,
  isAssigningMailbox: false,

  threadsFilters: {
    status: "all",
    priority: "",
    search: "",
    page: 1,
    limit: 20,
  },

  messagesFilters: {
    page: 1,
    limit: 50,
  },

  threadsPagination: {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  },

  messagesPagination: {
    page: 1,
    limit: 50,
    total: 0,
    totalPages: 0,
  },

  callHistory: [],
  isLoadingCallHistory: false,
  callHistoryPagination: { page: 1, limit: 50, total: 0, totalPages: 0 },

  error: null,
  isDeletingMessageId: null,
  latestThreadsRequestId: null,
  isLoadingMoreThreads: false,
};

/**
 * Upsert a thread into the list respecting the active status filter and
 * newest-first ordering. Missing threads are only inserted when no search is
 * active (we can't evaluate the search server-side match here).
 */
function upsertThreadInList(
  state: ConversationsState,
  conversationId: string,
  patch: Partial<ConversationThread>,
  opts: { insertIfMissing: boolean },
) {
  const wanted = state.threadsFilters.status === "closed" ? "closed" : "active";
  const idx = state.threads.findIndex((t) => t.conversation_id === conversationId);
  if (idx < 0) {
    const full = patch as ConversationThread;
    if (
      opts.insertIfMissing &&
      !state.threadsFilters.search &&
      full.conversation_id &&
      (full.status ?? "active") === wanted &&
      (!state.threadsFilters.priority ||
        full.priority === state.threadsFilters.priority)
    ) {
      state.threads.unshift(full);
      state.threadsPagination.total += 1;
    }
    return;
  }
  const prev = state.threads[idx];
  const updated = {
    ...prev,
    ...patch,
    // Never overwrite an already-resolved name with null from a partial patch.
    client_name: prev.client_name || patch.client_name || null,
  } as ConversationThread;
  const newer =
    !!updated.last_message_at &&
    new Date(updated.last_message_at).getTime() >
      new Date(prev.last_message_at || 0).getTime();
  if (updated.status && updated.status !== wanted) {
    state.threads.splice(idx, 1);
    state.threadsPagination.total = Math.max(0, state.threadsPagination.total - 1);
  } else if (newer || (patch.status === "active" && prev.status !== "active")) {
    state.threads.splice(idx, 1);
    state.threads.unshift(updated);
  } else {
    state.threads[idx] = updated;
  }
}

// Async thunks
export const fetchConversationThreads = createAsyncThunk(
  "conversations/fetchThreads",
  async (
    params: {
      page?: number;
      limit?: number;
      status?: string;
      priority?: string;
      search?: string;
    } = {},
    { getState, rejectWithValue },
  ) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      const { data } = await axios.get<GetConversationThreadsResponse>(
        "/api/conversations/threads",
        {
          headers: { Authorization: `Bearer ${sessionToken}` },
          params,
        },
      );
      return data;
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message || "Failed to fetch conversation threads",
      );
    }
  },
);

/**
 * Fetch one thread by id (deep links like /admin/conversations?conversation=…).
 * Same visibility rules as the list; ignores the status filter so closed
 * threads open too. Resolves to null when not found / not visible.
 */
export const fetchConversationThreadById = createAsyncThunk(
  "conversations/fetchThreadById",
  async (conversationId: string, { getState, rejectWithValue }) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      const { data } = await axios.get<GetConversationThreadsResponse>(
        "/api/conversations/threads",
        {
          headers: { Authorization: `Bearer ${sessionToken}` },
          params: { conversation_id: conversationId, limit: 1 },
        },
      );
      return data.threads?.[0] ?? null;
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error ||
          error.response?.data?.message ||
          "Failed to open conversation",
      );
    }
  },
);

/**
 * Realtime events are PII-free (just an id). Re-fetch the thread through the
 * access-checked API; null means it's gone or no longer visible to me.
 */
export const refreshThreadFromRealtime = createAsyncThunk(
  "conversations/refreshThreadFromRealtime",
  async (conversationId: string, { getState }) => {
    const { sessionToken } = (getState() as RootState).brokerAuth;
    const { data } = await axios.get<GetConversationThreadsResponse>(
      "/api/conversations/threads",
      {
        headers: { Authorization: `Bearer ${sessionToken}` },
        params: { conversation_id: conversationId, limit: 1 },
      },
    );
    return { conversationId, thread: data.threads?.[0] ?? null };
  },
);

/** Append the next page of threads (infinite scroll) using the active filters. */
export const fetchMoreConversationThreads = createAsyncThunk(
  "conversations/fetchMoreThreads",
  async (_: void, { getState, rejectWithValue }) => {
    const state = getState() as RootState;
    const { sessionToken } = state.brokerAuth;
    const { threadsFilters, threadsPagination } = state.conversations;
    try {
      const { data } = await axios.get<GetConversationThreadsResponse>(
        "/api/conversations/threads",
        {
          headers: { Authorization: `Bearer ${sessionToken}` },
          params: { ...threadsFilters, page: threadsPagination.page + 1 },
        },
      );
      return data;
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error ||
          error.response?.data?.message ||
          "Failed to load more conversations",
      );
    }
  },
  {
    condition: (_, { getState }) => {
      const { conversations } = getState() as RootState;
      return (
        !conversations.isLoadingMoreThreads &&
        !conversations.isLoadingThreads &&
        conversations.threadsPagination.page <
          conversations.threadsPagination.totalPages
      );
    },
  },
);

export const fetchConversationMessages = createAsyncThunk(
  "conversations/fetchMessages",
  async (
    {
      conversationId,
      page = 1,
      // Default 200 so the newest sent message is always in the first page
      // (API returns DESC order which we reverse in the reducer — see below).
      limit = 200,
    }: {
      conversationId: string;
      page?: number;
      limit?: number;
    },
    { getState, rejectWithValue },
  ) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      const { data } = await axios.get<GetConversationMessagesResponse>(
        `/api/conversations/${conversationId}/messages`,
        {
          headers: { Authorization: `Bearer ${sessionToken}` },
          params: { page, limit },
        },
      );
      // Attach the requested conversationId so the fulfilled reducer can
      // discard stale responses when the user has already switched threads.
      return { ...data, _requestedConversationId: conversationId };
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message ||
          "Failed to fetch conversation messages",
      );
    }
  },
);

export const sendMessage = createAsyncThunk(
  "conversations/sendMessage",
  async (messageData: SendMessageRequest, { getState, rejectWithValue }) => {
    try {
      const { sessionToken, user } = (getState() as RootState).brokerAuth;
      const { data } = await axios.post<SendMessageResponse>(
        "/api/conversations/send",
        messageData,
        {
          headers: { Authorization: `Bearer ${sessionToken}` },
        },
      );
      // Attach the outgoing fields so the reducer can immediately append the
      // confirmed message to state.messages — no separate fetch required.
      return {
        ...data,
        body: messageData.body ?? null,
        media_url: messageData.media_url ?? null,
        communication_type: messageData.communication_type,
        from_broker_id: user?.id ?? null,
      };
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message || "Failed to send message",
      );
    }
  },
);

export const deleteMessage = createAsyncThunk(
  "conversations/deleteMessage",
  async (
    {
      conversationId,
      messageId,
    }: { conversationId: string; messageId: number | string },
    { getState, rejectWithValue },
  ) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      await axios.delete(
        `/api/conversations/${conversationId}/messages/${messageId}`,
        { headers: { Authorization: `Bearer ${sessionToken}` } },
      );
      return { conversationId, messageId };
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message || "Failed to delete message",
      );
    }
  },
);

export const updateConversation = createAsyncThunk(
  "conversations/updateConversation",
  async (
    {
      conversationId,
      updates,
    }: {
      conversationId: string;
      updates: UpdateConversationRequest;
    },
    { getState, rejectWithValue },
  ) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      const { data } = await axios.put<UpdateConversationResponse>(
        `/api/conversations/${conversationId}`,
        updates,
        {
          headers: { Authorization: `Bearer ${sessionToken}` },
        },
      );
      return data;
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message || "Failed to update conversation",
      );
    }
  },
);

export const deleteConversation = createAsyncThunk(
  "conversations/deleteConversation",
  async (conversationId: string, { getState, rejectWithValue }) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      await axios.delete(`/api/conversations/${conversationId}`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      return conversationId;
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message || "Failed to delete conversation",
      );
    }
  },
);

export const fetchConversationTemplates = createAsyncThunk(
  "conversations/fetchTemplates",
  async (type: string | void, { getState, rejectWithValue }) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      const { data } = await axios.get<GetConversationTemplatesResponse>(
        "/api/conversations/templates",
        {
          headers: { Authorization: `Bearer ${sessionToken}` },
          params: type ? { type } : {},
        },
      );
      return data.templates;
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message ||
          "Failed to fetch conversation templates",
      );
    }
  },
);

export const fetchConversationStats = createAsyncThunk(
  "conversations/fetchStats",
  async (_, { getState, rejectWithValue }) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      const { data } = await axios.get<GetConversationStatsResponse>(
        "/api/conversations/stats",
        {
          headers: { Authorization: `Bearer ${sessionToken}` },
        },
      );
      return data.stats;
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message || "Failed to fetch conversation stats",
      );
    }
  },
);

export const fetchCallHistory = createAsyncThunk(
  "conversations/fetchCallHistory",
  async (
    { page = 1, limit = 50 }: { page?: number; limit?: number } = {},
    { getState, rejectWithValue },
  ) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      const { data } = await axios.get<GetCallHistoryResponse>(
        "/api/voice/calls",
        {
          headers: { Authorization: `Bearer ${sessionToken}` },
          params: { page, limit },
        },
      );
      return data;
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message || "Failed to fetch call history",
      );
    }
  },
);

export const fetchConversationMailboxes = createAsyncThunk(
  "conversations/fetchMailboxes",
  async (_, { getState, rejectWithValue }) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      const { data } = await axios.get<GetConversationMailboxesResponse>(
        "/api/conversations/mailboxes",
        {
          headers: { Authorization: `Bearer ${sessionToken}` },
        },
      );
      return data.mailboxes;
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message ||
          "Failed to fetch conversation mailboxes",
      );
    }
  },
);

export const connectOffice365Mailbox = createAsyncThunk(
  "conversations/connectOffice365Mailbox",
  async (
    {
      mailbox_email,
      display_name,
      target_broker_id,
      return_path,
    }: {
      mailbox_email: string;
      display_name?: string;
      target_broker_id?: number;
      return_path?: string;
    },
    { getState, rejectWithValue },
  ) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      const { data } = await axios.post<ConnectOffice365MailboxResponse>(
        "/api/conversations/mailboxes/office365/connect",
        {
          mailbox_email,
          display_name,
          target_broker_id,
          return_path,
        },
        { headers: { Authorization: `Bearer ${sessionToken}` } },
      );
      return data;
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message || "Failed to start Office365 connection",
      );
    }
  },
);

export const disconnectConversationMailbox = createAsyncThunk(
  "conversations/disconnectConversationMailbox",
  async (mailboxId: number, { getState, rejectWithValue }) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      await axios.delete(`/api/conversations/mailboxes/${mailboxId}`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      return { mailboxId };
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message || "Failed to disconnect mailbox",
      );
    }
  },
);

export const syncConversationMailbox = createAsyncThunk(
  "conversations/syncConversationMailbox",
  async (mailboxId: number, { getState, rejectWithValue }) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      const { data } = await axios.post<SyncConversationMailboxResponse>(
        `/api/conversations/mailboxes/${mailboxId}/sync`,
        {},
        { headers: { Authorization: `Bearer ${sessionToken}` } },
      );
      return data;
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message || "Failed to sync mailbox",
      );
    }
  },
);

export const assignConversationMailbox = createAsyncThunk(
  "conversations/assignConversationMailbox",
  async (
    {
      mailboxId,
      assigned_broker_id,
      is_default,
    }: {
      mailboxId: number;
      assigned_broker_id: number;
      is_default?: boolean;
    },
    { getState, rejectWithValue },
  ) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      const { data } = await axios.patch<AssignConversationMailboxResponse>(
        `/api/conversations/mailboxes/${mailboxId}/assign`,
        { assigned_broker_id, is_default },
        { headers: { Authorization: `Bearer ${sessionToken}` } },
      );
      return { ...data, assigned_broker_id, is_default, mailboxId };
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || error.response?.data?.message || "Failed to assign mailbox",
      );
    }
  },
);

export const saveContactFromConversation = createAsyncThunk(
  "conversations/saveContactFromConversation",
  async (
    {
      conversationId,
      first_name,
      last_name,
      email,
      phone,
      alternate_phone,
      date_of_birth,
      address_street,
      address_city,
      address_state,
      address_zip,
      employment_status,
      income_type,
      annual_income,
      credit_score,
      citizenship_status,
      create_pipeline_draft,
      loan_type,
      notes,
    }: {
      conversationId: string;
      first_name: string;
      last_name: string;
      email?: string;
      phone?: string;
      alternate_phone?: string;
      date_of_birth?: string;
      address_street?: string;
      address_city?: string;
      address_state?: string;
      address_zip?: string;
      employment_status?: string;
      income_type?: "W-2" | "1099" | "Self-Employed" | "Investor" | "Mixed";
      annual_income?: number;
      credit_score?: number;
      citizenship_status?:
        | "us_citizen"
        | "permanent_resident"
        | "non_resident"
        | "other";
      create_pipeline_draft?: boolean;
      loan_type?: "purchase" | "refinance";
      notes?: string;
    },
    { getState, rejectWithValue },
  ) => {
    try {
      const { sessionToken } = (getState() as RootState).brokerAuth;
      const { data } = await axios.post(
        `/api/conversations/${conversationId}/save-contact`,
        {
          first_name,
          last_name,
          email,
          phone,
          alternate_phone,
          date_of_birth,
          address_street,
          address_city,
          address_state,
          address_zip,
          employment_status,
          income_type,
          annual_income,
          credit_score,
          citizenship_status,
          create_pipeline_draft,
          loan_type,
          notes,
        },
        { headers: { Authorization: `Bearer ${sessionToken}` } },
      );
      return { conversationId, ...data };
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || "Failed to save contact",
      );
    }
  },
);

const conversationsSlice = createSlice({
  name: "conversations",
  initialState,
  reducers: {
    // Thread management
    setCurrentThread: (state, action) => {
      state.currentThread = action.payload;
      state.messages = []; // Clear messages when switching threads
    },

    clearCurrentThread: (state) => {
      state.currentThread = null;
      state.messages = [];
    },

    // Filters
    setThreadsFilters: (state, action) => {
      state.threadsFilters = {
        ...state.threadsFilters,
        ...action.payload,
      };
    },

    setMessagesFilters: (state, action) => {
      state.messagesFilters = {
        ...state.messagesFilters,
        ...action.payload,
      };
    },

    // Patch recording_url + recording_duration on a single call message once ready
    patchMessageRecording: (
      state,
      action: {
        payload: {
          external_id: string;
          recording_url: string;
          recording_duration?: number | null;
        };
      },
    ) => {
      const idx = state.messages.findIndex(
        (m) => m.external_id === action.payload.external_id,
      );
      if (idx !== -1) {
        (state.messages[idx] as any).recording_url =
          action.payload.recording_url;
        if (action.payload.recording_duration != null) {
          (state.messages[idx] as any).recording_duration =
            action.payload.recording_duration;
        }
      }
    },

    // Error handling
    clearError: (state) => {
      state.error = null;
    },

    // Real-time message updates
    addNewMessage: (state, action) => {
      const message = action.payload;

      // Add to messages if it belongs to current conversation
      if (
        state.currentThread &&
        message.conversation_id === state.currentThread.conversation_id
      ) {
        // Append to the end — state.messages is sorted oldest-first (ASC)
        state.messages.push(message);
      }

      // Update thread preview
      const threadIndex = state.threads.findIndex(
        (thread) => thread.conversation_id === message.conversation_id,
      );

      if (threadIndex !== -1) {
        const thread = state.threads[threadIndex];

        // Update thread with new message info
        const updatedThread = {
          ...thread,
          last_message_at: message.created_at,
          last_message_preview: message.body.substring(0, 200),
          last_message_type: message.communication_type,
          message_count: thread.message_count + 1,
          unread_count:
            message.direction === "inbound"
              ? thread.unread_count + 1
              : thread.unread_count,
        };

        // Remove from current position and add to beginning
        state.threads.splice(threadIndex, 1);
        state.threads.unshift(updatedThread);

        // Update current thread if it matches — preserve resolved client_name
        if (
          state.currentThread &&
          state.currentThread.conversation_id === message.conversation_id
        ) {
          state.currentThread = {
            ...updatedThread,
            client_name:
              state.currentThread.client_name ||
              updatedThread.client_name ||
              null,
          };
        }
      }
    },

    // Mark messages as read
    markConversationAsRead: (state, action) => {
      const conversationId = action.payload;

      // Update thread unread count
      const thread = state.threads.find(
        (t) => t.conversation_id === conversationId,
      );
      if (thread) {
        thread.unread_count = 0;
      }

      // Update current thread
      if (
        state.currentThread &&
        state.currentThread.conversation_id === conversationId
      ) {
        state.currentThread.unread_count = 0;
      }
    },

    // Remove a thread from the list — used when another broker claims an
    // unassigned shared-inbox thread so it disappears from everyone else's view.
    removeThread: (state, action: { payload: string }) => {
      const conversationId = action.payload;
      state.threads = state.threads.filter(
        (t) => t.conversation_id !== conversationId,
      );
      if (state.currentThread?.conversation_id === conversationId) {
        state.currentThread = null;
        state.messages = [];
      }
    },

    // Real-time thread update from Ably (status change, priority, tags, etc.).
    // Merges the partial update into the existing thread without a refetch.
    threadUpdatedRealtime: (
      state,
      action: { payload: { conversationId: string; thread: any } },
    ) => {
      const { conversationId, thread } = action.payload;
      upsertThreadInList(state, conversationId, thread, { insertIfMissing: false });
      if (state.currentThread?.conversation_id === conversationId) {
        // Preserve already-resolved client_name — never overwrite with null
        // from a raw Ably push that hasn't done the broker JOIN.
        const resolvedName =
          state.currentThread.client_name || thread.client_name || null;
        state.currentThread = {
          ...state.currentThread,
          ...thread,
          client_name: resolvedName,
        };
      }
    },

    // Real-time read receipt from Ably — zero out unread badge for everyone.
    threadReadRealtime: (state, action: { payload: string }) => {
      const conversationId = action.payload;
      const thread = state.threads.find(
        (t) => t.conversation_id === conversationId,
      );
      if (thread) thread.unread_count = 0;
      if (state.currentThread?.conversation_id === conversationId) {
        state.currentThread.unread_count = 0;
      }
    },
  },

  extraReducers: (builder) => {
    // Fetch conversation threads
    builder
      .addCase(fetchConversationThreads.pending, (state, action) => {
        state.isLoadingThreads = true;
        state.latestThreadsRequestId = action.meta.requestId;
        state.error = null;
      })
      .addCase(fetchConversationThreads.fulfilled, (state, action) => {
        // Search fires per keystroke: never let an older (slower) response
        // overwrite the results of a newer query.
        if (action.meta.requestId !== state.latestThreadsRequestId) return;
        state.isLoadingThreads = false;
        state.threads = action.payload.threads;
        state.threadsPagination = action.payload.pagination;
        state.error = null;
        // Keep currentThread in sync so the right panel shows updated data
        if (state.currentThread) {
          const fresh = action.payload.threads.find(
            (t) => t.conversation_id === state.currentThread!.conversation_id,
          );
          if (fresh) state.currentThread = fresh;
        }
      })
      .addCase(fetchConversationThreads.rejected, (state, action) => {
        if (action.meta.requestId !== state.latestThreadsRequestId) return;
        state.isLoadingThreads = false;
        state.error = action.payload as string;
      });

    builder
      .addCase(fetchMoreConversationThreads.pending, (state) => {
        state.isLoadingMoreThreads = true;
      })
      .addCase(fetchMoreConversationThreads.fulfilled, (state, action) => {
        state.isLoadingMoreThreads = false;
        // A fresh page-1 fetch (search/filter change) started meanwhile — the
        // appended page belongs to the old query, drop it.
        if (state.isLoadingThreads) return;
        const seen = new Set(state.threads.map((t) => t.conversation_id));
        for (const t of action.payload.threads) {
          if (!seen.has(t.conversation_id)) state.threads.push(t);
        }
        state.threadsPagination = action.payload.pagination;
      })
      .addCase(fetchMoreConversationThreads.rejected, (state, action) => {
        state.isLoadingMoreThreads = false;
        state.error = (action.payload as string) || "Failed to load more conversations";
      });

    builder.addCase(refreshThreadFromRealtime.fulfilled, (state, action) => {
      const { conversationId, thread } = action.payload;
      if (!thread) {
        // Deleted, or no longer visible to me (e.g. claimed by another broker).
        const i = state.threads.findIndex((t) => t.conversation_id === conversationId);
        if (i >= 0) state.threads.splice(i, 1);
        return;
      }
      upsertThreadInList(state, conversationId, thread, { insertIfMissing: true });
      if (state.currentThread?.conversation_id === conversationId) {
        state.currentThread = {
          ...state.currentThread,
          ...thread,
          client_name: state.currentThread.client_name || thread.client_name,
        };
      }
    });

    builder.addCase(fetchConversationThreadById.fulfilled, (state, action) => {
      const t = action.payload;
      if (!t) return;
      const i = state.threads.findIndex((x) => x.conversation_id === t.conversation_id);
      if (i >= 0) state.threads[i] = t;
      else state.threads.unshift(t);
    });

    // Fetch conversation messages
    builder
      .addCase(fetchConversationMessages.pending, (state) => {
        state.isLoadingMessages = true;
        state.error = null;
      })
      .addCase(fetchConversationMessages.fulfilled, (state, action) => {
        // ── Stale-fetch guard ────────────────────────────────────────────────
        // If the user switched threads while this request was in-flight, the
        // response belongs to a different conversation. Discard it so we never
        // overwrite the current thread’s messages with stale data.
        const requestedConvId =
          (action.payload as any)._requestedConversationId ||
          action.payload.thread?.conversation_id;
        if (
          state.currentThread?.conversation_id &&
          requestedConvId &&
          state.currentThread.conversation_id !== requestedConvId
        ) {
          // Stale: the current thread's own request is still in flight, so
          // leave isLoadingMessages as-is.
          return;
        }
        state.isLoadingMessages = false;

        // The API returns messages DESC (newest first) so the newest message
        // is always in the first page regardless of total count. Reverse to
        // ASC before storing so the render loop (oldest-top, newest-bottom)
        // works without a .reverse() in the component.
        state.messages = action.payload.messages.slice().reverse();

        // Preserve the already-resolved client_name from the thread list if the
        // API somehow returns null for the same conversation (e.g. broker-phone
        // match timing gap). Only carry forward the name when conversation_id
        // matches to avoid a race-condition where a different thread’s name leaks.
        const sameConversation =
          state.currentThread?.conversation_id ===
          action.payload.thread?.conversation_id;
        state.currentThread = {
          ...action.payload.thread,
          // Always preserve conversation_id — if the API response somehow has it
          // missing (empty threadInfo row), fall back to the existing value so the
          // compose box can still thread messages correctly.
          conversation_id:
            action.payload.thread?.conversation_id ||
            state.currentThread?.conversation_id,
          client_name:
            (sameConversation ? state.currentThread?.client_name : null) ||
            action.payload.thread?.client_name ||
            null,
        };
        state.messagesPagination = action.payload.pagination;
        state.error = null;
      })
      .addCase(fetchConversationMessages.rejected, (state, action) => {
        state.isLoadingMessages = false;
        state.error = action.payload as string;
      });

    // Send message
    builder
      .addCase(sendMessage.pending, (state) => {
        state.isSendingMessage = true;
        state.error = null;
      })
      .addCase(sendMessage.fulfilled, (state, action) => {
        state.isSendingMessage = false;
        state.error = null;
        const convId = action.payload?.conversation_id;
        const body = action.payload?.body ?? null;
        const now = new Date().toISOString();
        if (!convId) return;

        const existing = state.threads.find(
          (t) => t.conversation_id === convId,
        );
        if (existing) {
          // Update preview / count on the existing thread immediately so the
          // sidebar doesn't keep showing "No messages yet" until the next fetch.
          existing.last_message_preview = body
            ? body.slice(0, 200)
            : existing.last_message_preview;
          existing.last_message_at = now;
          existing.message_count = (existing.message_count ?? 0) + 1;
          // Note: we deliberately do NOT auto-reopen a closed thread when the
          // broker sends an outbound message. A broker who closed a thread
          // expects it to stay closed; reopening requires an explicit action.
          // Bubble the thread to the top
          state.threads = [
            existing,
            ...state.threads.filter((t) => t.conversation_id !== convId),
          ];
          // Keep the right-pane currentThread in sync so the header / status
          // chip flips to "active" immediately without waiting for a refetch.
          if (state.currentThread?.conversation_id === convId) {
            state.currentThread = { ...state.currentThread, ...existing };
          }
        } else {
          // New thread — add a placeholder so it appears immediately while
          // fetchConversationThreads runs (avoids TiDB replication lag gap).
          const placeholder: ConversationThread = {
            id: 0,
            conversation_id: convId,
            broker_id: null,
            last_message_at: now,
            last_message_preview: body ? body.slice(0, 200) : null,
            last_message_type: "sms",
            message_count: 1,
            unread_count: 0,
            priority: "normal",
            status: "active",
            created_at: now,
            updated_at: now,
          };
          state.threads.unshift(placeholder);
        }

        // ── Immediate message append ─────────────────────────────────────────
        // Append the confirmed sent message directly to state.messages so it
        // appears instantly regardless of total message count (no pagination
        // gap). The Ably "new-message" event will trigger a real fetch shortly
        // after, which replaces this synthetic entry with the full DB record.
        if (
          state.currentThread?.conversation_id === convId &&
          action.payload.communication_id
        ) {
          const alreadyInState = state.messages.some(
            (m) => m.id === action.payload.communication_id,
          );
          if (!alreadyInState) {
            state.messages.push({
              id: action.payload.communication_id,
              conversation_id: convId,
              communication_type:
                (action.payload as any).communication_type ?? "sms",
              direction: "outbound",
              body: body ?? "",
              status: "sent",
              delivery_status: "sent",
              from_broker_id: (action.payload as any).from_broker_id ?? null,
              to_user_id: null,
              from_user_id: null,
              to_broker_id: null,
              external_id: action.payload.external_id ?? null,
              media_url: (action.payload as any).media_url ?? null,
              message_type: "text",
              created_at: now,
              sent_at: now,
            } as any);
          }
        }
      })
      .addCase(sendMessage.rejected, (state, action) => {
        state.isSendingMessage = false;
        state.error = action.payload as string;
      });

    // Delete message — only remove from state on confirmed success
    builder
      .addCase(deleteMessage.pending, (state) => {
        state.error = null;
      })
      .addCase(deleteMessage.fulfilled, (state, action) => {
        const { messageId } = action.payload;
        state.isDeletingMessageId = null;
        state.messages = state.messages.filter(
          (m) => String(m.id) !== String(messageId),
        );
      })
      .addCase(deleteMessage.rejected, (state, action) => {
        state.isDeletingMessageId = null;
        state.error = action.payload as string;
      });

    // Delete conversation (permanent)
    builder.addCase(deleteConversation.fulfilled, (state, action) => {
      const conversationId = action.payload;
      state.threads = state.threads.filter(
        (t) => t.conversation_id !== conversationId,
      );
      if (state.currentThread?.conversation_id === conversationId) {
        state.currentThread = null;
        state.messages = [];
      }
    });

    // Update conversation
    builder
      .addCase(updateConversation.pending, (state) => {
        state.error = null;
      })
      .addCase(updateConversation.fulfilled, (state, action) => {
        const updatedThread = action.payload.thread;

        // Update in threads list
        const index = state.threads.findIndex(
          (thread) => thread.conversation_id === updatedThread.conversation_id,
        );
        if (index !== -1) {
          state.threads[index] = updatedThread;
        }

        // Update current thread
        if (
          state.currentThread &&
          state.currentThread.conversation_id === updatedThread.conversation_id
        ) {
          state.currentThread = updatedThread;
        }

        state.error = null;
      })
      .addCase(updateConversation.rejected, (state, action) => {
        state.error = action.payload as string;
      });

    // Fetch templates
    builder
      .addCase(fetchConversationTemplates.pending, (state) => {
        state.isLoadingTemplates = true;
        state.error = null;
      })
      .addCase(fetchConversationTemplates.fulfilled, (state, action) => {
        state.isLoadingTemplates = false;
        state.templates = action.payload;
        state.error = null;
      })
      .addCase(fetchConversationTemplates.rejected, (state, action) => {
        state.isLoadingTemplates = false;
        state.error = action.payload as string;
      });


    // Fetch stats
    builder
      .addCase(fetchConversationStats.pending, (state) => {
        state.isLoadingStats = true;
        state.error = null;
      })
      .addCase(fetchConversationStats.fulfilled, (state, action) => {
        state.isLoadingStats = false;
        state.stats = action.payload;
        state.error = null;
      })
      .addCase(fetchConversationStats.rejected, (state, action) => {
        state.isLoadingStats = false;
        state.error = action.payload as string;
      });

    // Fetch call history
    builder
      .addCase(fetchCallHistory.pending, (state) => {
        state.isLoadingCallHistory = true;
        state.error = null;
      })
      .addCase(fetchCallHistory.fulfilled, (state, action) => {
        state.isLoadingCallHistory = false;
        state.callHistory = action.payload.calls;
        state.callHistoryPagination = action.payload.pagination;
        state.error = null;
      })
      .addCase(fetchCallHistory.rejected, (state, action) => {
        state.isLoadingCallHistory = false;
        state.error = action.payload as string;
      });

    // Mailboxes
    builder
      .addCase(fetchConversationMailboxes.pending, (state) => {
        state.isLoadingMailboxes = true;
        state.error = null;
      })
      .addCase(fetchConversationMailboxes.fulfilled, (state, action) => {
        state.isLoadingMailboxes = false;
        state.mailboxes = action.payload;
        state.error = null;
      })
      .addCase(fetchConversationMailboxes.rejected, (state, action) => {
        state.isLoadingMailboxes = false;
        state.error = action.payload as string;
      });

    builder
      .addCase(connectOffice365Mailbox.pending, (state) => {
        state.isConnectingMailbox = true;
        state.error = null;
      })
      .addCase(connectOffice365Mailbox.fulfilled, (state) => {
        state.isConnectingMailbox = false;
        state.error = null;
      })
      .addCase(connectOffice365Mailbox.rejected, (state, action) => {
        state.isConnectingMailbox = false;
        state.error = action.payload as string;
      });

    builder
      .addCase(syncConversationMailbox.pending, (state) => {
        state.isSyncingMailbox = true;
        state.error = null;
      })
      .addCase(syncConversationMailbox.fulfilled, (state) => {
        state.isSyncingMailbox = false;
        state.error = null;
      })
      .addCase(syncConversationMailbox.rejected, (state, action) => {
        state.isSyncingMailbox = false;
        state.error = action.payload as string;
      });

    builder.addCase(
      disconnectConversationMailbox.fulfilled,
      (state, action) => {
        state.mailboxes = state.mailboxes.filter(
          (m) => m.id !== action.payload.mailboxId,
        );
      },
    );

    builder
      .addCase(assignConversationMailbox.pending, (state) => {
        state.isAssigningMailbox = true;
        state.error = null;
      })
      .addCase(assignConversationMailbox.fulfilled, (state, action) => {
        state.isAssigningMailbox = false;
        const mb = state.mailboxes.find(
          (m) => m.id === action.payload.mailboxId,
        );
        if (mb) {
          mb.assigned_broker_id = action.payload.assigned_broker_id;
          if (action.payload.is_default !== undefined) {
            // Clear previous default
            state.mailboxes.forEach((m) => (m.is_default = false));
            mb.is_default = !!action.payload.is_default;
          }
        }
      })
      .addCase(assignConversationMailbox.rejected, (state, action) => {
        state.isAssigningMailbox = false;
        state.error = action.payload as string;
      });

    builder.addCase(saveContactFromConversation.fulfilled, (state, action) => {
      const {
        conversationId: originalConvId,
        conversation_id: finalConvId,
        client_id,
        client_name,
        client_email,
      } = action.payload;

      // The API may have renamed the thread to conv_client_{id}
      const changed = finalConvId && finalConvId !== originalConvId;

      const thread = state.threads.find(
        (t) => t.conversation_id === originalConvId,
      );
      if (thread) {
        thread.client_id = client_id;
        thread.client_name = client_name;
        if (client_email) thread.client_email = client_email;
        if (changed) thread.conversation_id = finalConvId;
      }
      if (state.currentThread?.conversation_id === originalConvId) {
        state.currentThread = {
          ...state.currentThread,
          client_id,
          client_name,
          ...(client_email ? { client_email } : {}),
          ...(changed ? { conversation_id: finalConvId } : {}),
        };
      }
    });
  },
});

export const {
  setCurrentThread,
  clearCurrentThread,
  setThreadsFilters,
  setMessagesFilters,
  clearError,
  addNewMessage,
  markConversationAsRead,
  removeThread,
  threadUpdatedRealtime,
  threadReadRealtime,
  patchMessageRecording,
} = conversationsSlice.actions;

export default conversationsSlice.reducer;
