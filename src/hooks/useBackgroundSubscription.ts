import { useEffect } from 'react';
import { useAppStore } from '@/lib/store';
import { nostrApi } from '@/lib/api';

export function useBackgroundSubscription() {
  const {
    activePubkey,
    subscriptionEnabled,
    subscriptionNotificationEnabled,
    getAllRelays,
  } = useAppStore();
  const pubkey = activePubkey;
  // The subscription only reads public events with an ephemeral key, and its
  // settings are persisted to a file, so no credential is sent.

  useEffect(() => {
    const updateSubscriptionSettings = async () => {
      if (!pubkey) {
        console.log('📱 Subscription settings update skipped - no pubkey');
        return;
      }

      console.log('📱 Updating subscription settings from frontend:', {
        pubkey: pubkey.slice(0, 8),
        enabled: subscriptionEnabled,
        notification_enabled: subscriptionNotificationEnabled,
        relays: getAllRelays().length,
      });

      try {
        await nostrApi.updateSubscriptionSettings({
          pubkey,
          relays: getAllRelays(),
          enabled: subscriptionEnabled,
          notification_enabled: subscriptionNotificationEnabled,
        });
        console.log('✅ Subscription settings updated successfully');
      } catch (error) {
        console.error('❌ Failed to update subscription settings:', error);
      }
    };

    updateSubscriptionSettings();
  }, [
    pubkey,
    subscriptionEnabled,
    subscriptionNotificationEnabled,
    getAllRelays,
  ]);

  const checkSubscriptionStatus = async (): Promise<boolean> => {
    try {
      return await nostrApi.isSubscriptionRunning();
    } catch {
      return false;
    }
  };

  return {
    checkSubscriptionStatus,
  };
}
