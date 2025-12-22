import { invoke } from '@tauri-apps/api/core';

export interface CalendarEventRequest {
  title: string;
  description?: string;
  start: number;
  end?: number;
  location?: string;
  identifier: string;
  reminder_minutes?: number; // Add this to match backend struct
}

export interface NostrEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
}

export interface Contact {
  pubkey: string;
  alias?: string | null;
}

export const nostrApi = {
  verifyNsec: async (nsec: string): Promise<string> => {
    return await invoke('verify_nsec', { nsec });
  },

  generateNsec: async (): Promise<string> => {
    return await invoke('generate_new_nsec');
  },

  fetchEvents: async (
    pubkey: string,
    relays: string[]
  ): Promise<NostrEvent[]> => {
    return await invoke('fetch_calendar_events', { pubkey, relays });
  },

  publishEvent: async (
    nsec: string,
    relays: string[],
    eventData: CalendarEventRequest
  ): Promise<string> => {
    return await invoke('publish_calendar_event', { nsec, relays, eventData });
  },

  deleteEvent: async (
    nsec: string,
    relays: string[],
    eventId: string
  ): Promise<string> => {
    return await invoke('delete_calendar_event', { nsec, relays, eventId });
  },

  fetchContactList: async (
    pubkey: string,
    relays: string[]
  ): Promise<Contact[]> => {
    return await invoke('fetch_contact_list', { pubkey, relays });
  },

  sendDirectMessage: async (
    nsec: string,
    receiverPubkey: string,
    message: string,
    relays: string[]
  ): Promise<string> => {
    return await invoke('send_direct_message', {
      nsec,
      receiverPubkey,
      message,
      relays,
    });
  },
};
