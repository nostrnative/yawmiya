import { invoke } from '@tauri-apps/api/core';
import * as nostr from '@/lib/nostr';

export interface CalendarEventRequest {
  id?: string;
  title: string;
  description?: string;
  start: number;
  end?: number;
  location?: string;
  identifier: string;
  reminder_minutes?: number;
  is_all_day: boolean;
  old_event_id?: string;
  calendar_id?: string;
  color?: string;
  p_tags?: string[];
  is_private?: boolean;
  parent?: string;
  freq?: string;
  until?: number;
  use_different_timestamp?: boolean;
  start_tzid?: string;
  end_tzid?: string;
  start_date?: string;
  end_date?: string;
  email_notifications?: string[];
  email_method?: 'smtp' | 'llm' | 'service' | 'none';
  email_service_payment?: 'ecash' | 'lightning';
  is_invisible?: boolean;
  /** Target private calendar for a new invisible event (default personal). */
  group_pk?: string;
}

export interface CalendarRequest {
  name: string;
  description?: string;
  identifier: string;
}

export interface CalendarContactListRequest {
  identifier: string;
  contacts: string[];
  is_private: boolean;
}

export interface NostrEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  is_private: boolean;
  is_invisible?: boolean;
  /** Private calendar (group pubkey) holding an invisible event. */
  group_pk?: string;
  private_tags?: string[][];
}

/** Result of a group-calendar sync; deletions are explicit (tombstones). */
export interface GroupSync {
  events: NostrEvent[];
  deleted: string[];
  /** Calendar identifier → group pubkey holding it. */
  event_groups?: Record<string, string>;
  /**
   * Re-keyed calendars whose new key hasn't arrived (check invites). Their
   * events are listed read-only; writes to them are refused.
   */
  rekey_pending?: string[];
}

export type GroupRole = 'admin' | 'member';

export interface GroupMember {
  pubkey: string;
  role: GroupRole;
}

/** A private calendar as the webview sees it (never the group secret). */
export interface GroupSummary {
  group_pk: string;
  name: string;
  personal: boolean;
  epoch: number;
  members: GroupMember[];
  is_admin: boolean;
  invited_by?: string | null;
  created_at_ms: number;
}

export interface GroupInvite {
  id: string;
  group_pk: string;
  name: string;
  invited_by: string;
  epoch: number;
  received_at: number;
}

export interface GroupInviteCheck {
  /** All pending invites after the check. */
  invites: GroupInvite[];
  /** Gift wraps opened by this call. */
  scanned: number;
  /** Unopened gift wraps left; check again to continue. */
  remaining: number;
}

export interface Contact {
  pubkey: string;
  npub?: string;
  alias?: string | null;
}

export interface UserProfile {
  pubkey: string;
  npub?: string;
  name?: string | null;
  display_name?: string | null;
  about?: string | null;
  picture?: string | null;
  banner?: string | null;
  website?: string | null;
  nip05?: string | null;
}

export type BunkerConnection = nostr.BunkerConnection;
export type NostrConnectPairing = nostr.NostrConnectPairing;
export type PairingStatus = nostr.PairingStatus;
export type AccountRelayLists = nostr.AccountRelayLists;
export type BroadcastSummary = nostr.BroadcastSummary;

export const nostrApi = {
  verifyNsec: async (nsec: string, clientNsec?: string): Promise<string> => {
    return await nostr.verifyNsec(nsec.trim(), clientNsec);
  },

  /** Establish (or reuse) a NIP-46 session for a bunker:// URI. */
  bunkerConnect: async (
    uri: string,
    clientNsec?: string
  ): Promise<BunkerConnection> => {
    return await nostr.bunkerConnect(uri.trim(), clientNsec);
  },

  bunkerDisconnect: async (
    uri: string,
    clientNsec?: string
  ): Promise<boolean> => {
    return await nostr.bunkerDisconnect(uri.trim(), clientNsec);
  },

  bunkerTakeAuthUrls: async (scope: {
    token?: string;
    clientNsec?: string;
  }): Promise<string[]> => {
    return await nostr.bunkerTakeAuthUrls(scope);
  },

  nostrConnectStart: async (
    relays: string[],
    appName?: string
  ): Promise<NostrConnectPairing> => {
    return await nostr.nostrConnectStart(relays, appName);
  },

  nostrConnectPoll: async (token: string): Promise<PairingStatus> => {
    return await nostr.nostrConnectPoll(token);
  },

  nostrConnectCancel: async (token: string): Promise<void> => {
    return await nostr.nostrConnectCancel(token);
  },

  parsePubkey: async (pubkey: string): Promise<string> => {
    return await nostr.parsePubkey(pubkey);
  },

  generateNsec: async (): Promise<string> => {
    return await nostr.generateNewNsec();
  },

  hexToNpub: async (hex: string): Promise<string> => {
    return await nostr.hexToNpub(hex);
  },

  npubToHex: async (npub: string): Promise<string> => {
    return await nostr.npubToHex(npub);
  },

  fetchEvents: async (
    pubkey: string,
    relays: string[],
    nsec?: string,
    rangeStart?: number,
    rangeEnd?: number,
    authors?: string[],
    clientNsec?: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    filters?: any[]
  ): Promise<NostrEvent[]> => {
    return await nostr.fetchCalendarEvents(
      pubkey,
      nsec,
      relays,
      rangeStart,
      rangeEnd,
      authors,
      clientNsec,
      filters
    );
  },

  deriveCalendarKeys: async (
    deviceKeyHex: string
  ): Promise<{ public_key: string; secret_key: string }> => {
    return await nostr.deriveCalendarKeys(deviceKeyHex);
  },

  publishEvent: async (
    nsec: string,
    relays: string[],
    eventData: CalendarEventRequest,
    clientNsec?: string
  ): Promise<string> => {
    return await nostr.publishCalendarEvent(
      nsec,
      relays,
      eventData,
      clientNsec
    );
  },

  publishBatchEvents: async (
    nsec: string,
    relays: string[],
    events: CalendarEventRequest[],
    clientNsec?: string
  ): Promise<string[]> => {
    return await nostr.publishBatchCalendarEvents(
      nsec,
      relays,
      events,
      clientNsec
    );
  },

  deleteEvent: async (
    nsec: string,
    relays: string[],
    eventId: string | string[],
    clientNsec?: string
  ): Promise<string> => {
    const eventIds = Array.isArray(eventId) ? eventId : [eventId];
    return await nostr.deleteCalendarEvent(nsec, relays, eventIds, clientNsec);
  },

  fetchContactList: async (
    pubkey: string,
    relays: string[]
  ): Promise<Contact[]> => {
    return await nostr.fetchContactList(pubkey, relays);
  },

  updateContactList: async (
    nsec: string,
    relays: string[],
    contacts: Contact[],
    clientNsec?: string
  ): Promise<string> => {
    return await nostr.updateContactList(nsec, relays, contacts, clientNsec);
  },

  fetchProfiles: async (
    pubkeys: string[],
    relays: string[]
  ): Promise<UserProfile[]> => {
    return await nostr.fetchProfiles(pubkeys, relays);
  },

  fetchRelayLists: async (
    pubkey: string,
    relays: string[]
  ): Promise<AccountRelayLists> => {
    return await nostr.fetchRelayLists(pubkey, relays);
  },

  broadcastAccountEvents: async (
    pubkey: string,
    sourceRelays: string[],
    targetRelays: string[]
  ): Promise<BroadcastSummary> => {
    return await nostr.broadcastAccountEvents(
      pubkey,
      sourceRelays,
      targetRelays
    );
  },

  sendDirectMessage: async (
    nsec: string,
    receiverPubkey: string,
    message: string,
    relays: string[],
    clientNsec?: string
  ): Promise<string> => {
    return await nostr.sendDirectMessage(
      nsec,
      receiverPubkey,
      message,
      relays,
      clientNsec
    );
  },

  updateReminderSettings: async (settings: {
    pubkey: string | null;
    relays: string[];
    interval_minutes: number;
    enabled: boolean;
    only_contacts: boolean;
  }): Promise<void> => {
    return await invoke('update_reminder_settings', { settings });
  },

  updateSubscriptionSettings: async (settings: {
    pubkey: string | null;
    relays: string[];
    enabled: boolean;
    notification_enabled: boolean;
    last_notification_collected_at?: number | null;
  }): Promise<void> => {
    return await invoke('update_subscription_settings', { settings });
  },

  isSubscriptionRunning: async (): Promise<boolean> => {
    return await invoke('is_subscription_running');
  },

  decryptPrivateEvents: async (
    nsec: string,
    relays: string[],
    events: Array<{
      id: string;
      pubkey: string;
      encrypted_title?: string;
      encrypted_content?: string;
      encrypted_location?: string;
    }>,
    clientNsec?: string
  ): Promise<
    Array<{
      id: string;
      title?: string;
      description?: string;
      location?: string;
    }>
  > => {
    return await nostr.decryptPrivateEvents(nsec, relays, events, clientNsec);
  },

  fetchCalendars: async (
    pubkey: string,
    relays: string[]
  ): Promise<NostrEvent[]> => {
    return await nostr.fetchCalendars(pubkey, relays);
  },

  publishCalendar: async (
    nsec: string,
    relays: string[],
    calendar: CalendarRequest,
    clientNsec?: string
  ): Promise<string> => {
    return await nostr.publishCalendar(nsec, relays, calendar, clientNsec);
  },

  deleteCalendar: async (
    nsec: string,
    relays: string[],
    identifier: string,
    clientNsec?: string
  ): Promise<string> => {
    return await nostr.deleteCalendar(nsec, relays, identifier, clientNsec);
  },

  fetchCalendarContactLists: async (
    pubkey: string,
    relays: string[],
    nsec?: string,
    clientNsec?: string
  ): Promise<NostrEvent[]> => {
    return await nostr.fetchCalendarContactLists(
      pubkey,
      nsec,
      relays,
      clientNsec
    );
  },

  publishCalendarContactList: async (
    nsec: string,
    relays: string[],
    request: CalendarContactListRequest,
    clientNsec?: string
  ): Promise<string> => {
    return await nostr.publishCalendarContactList(
      nsec,
      relays,
      request,
      clientNsec
    );
  },

  fetchRSVPs: async (
    eventCoordinate: string,
    relays: string[]
  ): Promise<NostrEvent[]> => {
    return await nostr.fetchRsvps(eventCoordinate, relays);
  },

  fetchUserRSVPs: async (
    pubkey: string,
    relays: string[]
  ): Promise<NostrEvent[]> => {
    return await nostr.fetchUserRsvps(pubkey, relays);
  },

  fetchReceivedRSVPs: async (
    pubkey: string,
    relays: string[]
  ): Promise<NostrEvent[]> => {
    return await nostr.fetchReceivedRsvps(pubkey, relays);
  },

  publishRSVP: async (
    nsec: string,
    relays: string[],
    eventCoordinate: string,
    status: 'accepted' | 'declined' | 'tentative',
    eventAuthor?: string,
    clientNsec?: string,
    fb?: 'free' | 'busy',
    content?: string
  ): Promise<string> => {
    return await nostr.publishRsvp(
      nsec,
      relays,
      eventCoordinate,
      status,
      eventAuthor,
      clientNsec,
      fb,
      content
    );
  },

  updateSyncSettings: async (settings: {
    local_relay: string | null;
    remote_relays: string[];
    pubkey: string | null;
    nsec: string | null;
    client_nsec?: string | null;
    interval_minutes: number;
    enabled: boolean;
    only_contacts: boolean;
    last_sync_timestamp: number | null;
    interested_contact_pubkeys: string[];
  }): Promise<void> => {
    return await invoke('update_sync_settings', { settings });
  },

  triggerSync: async (forceAll?: boolean): Promise<void> => {
    return await invoke('trigger_sync', { forceAll });
  },

  getAppVersion: async (): Promise<string> => {
    return await invoke('get_app_version');
  },

  sendEmail: async (
    config: {
      server: string;
      port: number;
      username: string;
      password: string;
      from_email: string;
    },
    recipient: string,
    cc_emails: string[],
    subject: string,
    body: string
  ): Promise<void> => {
    return await invoke('send_email', {
      config,
      recipient,
      ccEmails: cc_emails,
      subject,
      body,
    });
  },

  sendEmailViaLlm: async (
    config: {
      instruction: string;
    },
    recipient: string,
    cc_emails: string[],
    subject: string,
    body: string
  ): Promise<void> => {
    return await invoke('send_email_via_llm', {
      config,
      recipient,
      ccEmails: cc_emails,
      subject,
      body,
    });
  },

  sendEmailViaService: async (
    config: {
      endpoint: string;
      api_key: string;
      payment_method: string;
    },
    recipient: string,
    cc_emails: string[],
    subject: string,
    body: string
  ): Promise<void> => {
    return await invoke('send_email_via_service', {
      config,
      recipient,
      ccEmails: cc_emails,
      subject,
      body,
    });
  },

  fetchGroupEvents: async (
    nsec: string,
    relays: string[],
    clientNsec?: string
  ): Promise<GroupSync> => {
    return await invoke('fetch_group_events', {
      key: nsec,
      relays,
      clientNsec,
    });
  },

  /**
   * Publish into a private calendar. An existing entry stays in its group;
   * a new one goes to `groupPk`, or to the personal calendar when omitted.
   */
  publishGroupEvent: async (
    nsec: string,
    relays: string[],
    event: CalendarEventRequest,
    clientNsec?: string,
    groupPk?: string
  ): Promise<NostrEvent> => {
    return await invoke('publish_group_event', {
      key: nsec,
      relays,
      event,
      groupPk,
      clientNsec,
    });
  },

  /** Syncs, then lists active private calendars (no secrets). */
  listGroups: async (
    nsec: string,
    relays: string[],
    clientNsec?: string
  ): Promise<GroupSummary[]> => {
    return await invoke('list_groups', { key: nsec, relays, clientNsec });
  },

  createGroup: async (
    nsec: string,
    relays: string[],
    name: string,
    clientNsec?: string
  ): Promise<GroupSummary> => {
    return await invoke('create_group', {
      key: nsec,
      relays,
      name,
      clientNsec,
    });
  },

  /** `members` may be npubs or hex pubkeys. */
  inviteGroupMembers: async (
    nsec: string,
    relays: string[],
    groupPk: string,
    members: string[],
    clientNsec?: string
  ): Promise<GroupSummary> => {
    return await invoke('invite_group_members', {
      key: nsec,
      relays,
      groupPk,
      members,
      clientNsec,
    });
  },

  /** Removes a member by rotating the calendar key; returns the new group. */
  removeGroupMember: async (
    nsec: string,
    relays: string[],
    groupPk: string,
    member: string,
    clientNsec?: string
  ): Promise<GroupSummary> => {
    return await invoke('remove_group_member', {
      key: nsec,
      relays,
      groupPk,
      member,
      clientNsec,
    });
  },

  leaveGroup: async (
    nsec: string,
    relays: string[],
    groupPk: string,
    clientNsec?: string
  ): Promise<void> => {
    return await invoke('leave_group', {
      key: nsec,
      relays,
      groupPk,
      clientNsec,
    });
  },

  /** Pending invites as of the last sync (no relay traffic). */
  listGroupInvites: async (
    nsec: string,
    relays: string[],
    clientNsec?: string
  ): Promise<GroupInvite[]> => {
    return await invoke('list_group_invites', {
      key: nsec,
      relays,
      clientNsec,
    });
  },

  /**
   * Open at most 20 of the newest unscanned gift wraps (2 signer requests
   * each) looking for invites. The only invite discovery for remote
   * signers; local keys also scan automatically on every calendar fetch.
   */
  checkGroupInvites: async (
    nsec: string,
    relays: string[],
    clientNsec?: string
  ): Promise<GroupInviteCheck> => {
    return await invoke('check_group_invites', {
      key: nsec,
      relays,
      clientNsec,
    });
  },

  acceptGroupInvite: async (
    nsec: string,
    relays: string[],
    inviteId: string,
    clientNsec?: string
  ): Promise<GroupSummary> => {
    return await invoke('accept_group_invite', {
      key: nsec,
      relays,
      inviteId,
      clientNsec,
    });
  },

  declineGroupInvite: async (
    nsec: string,
    relays: string[],
    inviteId: string,
    clientNsec?: string
  ): Promise<void> => {
    return await invoke('decline_group_invite', {
      key: nsec,
      relays,
      inviteId,
      clientNsec,
    });
  },

  deleteGroupEvent: async (
    nsec: string,
    relays: string[],
    identifier: string,
    clientNsec?: string
  ): Promise<void> => {
    return await invoke('delete_group_event', {
      key: nsec,
      relays,
      identifier,
      clientNsec,
    });
  },

  signZapRequest: async (
    nsec: string,
    params: {
      recipient_pubkey: string;
      relays: string[];
      amount_msats?: number;
      lnurl?: string;
      message?: string;
      event_id?: string;
    },
    clientNsec?: string
  ): Promise<string> => {
    return await invoke('sign_zap_request', { nsec, params, clientNsec });
  },

  fetchZapReceipt: async (
    eventId: string,
    relays: string[]
  ): Promise<string | null> => {
    return await invoke('fetch_zap_receipt', { eventId, relays });
  },
};
