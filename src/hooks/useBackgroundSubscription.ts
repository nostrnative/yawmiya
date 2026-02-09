import { useEffect } from 'react';
import { useAppStore } from '@/lib/store';
import { nostrApi } from '@/lib/api';

export function useBackgroundSubscription() {
  const {
    activePubkey,
    accounts,
    subscriptionEnabled,
    subscriptionNotificationEnabled,
    getAllRelays,
  } = useAppStore();
  const activeAccount = activePubkey ? accounts[activePubkey] : null;
  const pubkey = activePubkey;
  const nsec = activeAccount?.nsec;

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
          nsec: nsec || null,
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
    nsec,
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
