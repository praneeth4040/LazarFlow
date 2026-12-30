
import { useEffect, useContext } from 'react';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { navigationRef } from '../shared/navigation/navigationRef';
import { UserContext } from '../context/UserContext';
import { registerPushToken } from '../lib/dataService';
import { navigateForNotification } from '../lib/notifications';

Notifications.setNotificationHandler({
    handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
    }),
});

export const usePushNotifications = () => {
    const { user } = useContext(UserContext);
    useEffect(() => {
        if (!user?.id) return;
        let active = true;
        const listener = Notifications.addNotificationResponseReceivedListener(response => {
            const data = response?.notification?.request?.content?.data || {};
            navigateForNotification((...args) => {
                if (active && navigationRef.isReady()) navigationRef.navigate(...args);
            }, data);
        });
        return () => {
            active = false;
            listener.remove();
        };
    }, [user?.id]);

    // Request permission AND get token AFTER user logs in
    useEffect(() => {
        if (!user?.id) return; // Don't run if no user

        let isMounted = true;

        const setupNotificationsAfterLogin = async () => {

            // Set up notification channel for Android
            if (Platform.OS === 'android') {
                await Notifications.setNotificationChannelAsync('default', {
                    name: 'default',
                    importance: Notifications.AndroidImportance.MAX,
                    vibrationPattern: [0, 250, 250, 250],
                    lightColor: '#FF231F7C',
                });
            }

            // Request permissions
            const { status: existingStatus } = await Notifications.getPermissionsAsync();
            let finalStatus = existingStatus;
            if (existingStatus !== 'granted') {
                const { status } = await Notifications.requestPermissionsAsync();
                finalStatus = status;
            }

            if (finalStatus !== 'granted') {
                return;
            }

            try {
                // Fetch the Expo Push Token
                // Explicitly provide projectId from app.json/Constants for reliability
                const projectId = Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;

                const { data: expoToken } = await Notifications.getExpoPushTokenAsync({
                    projectId: projectId
                });

                if (!isMounted) return;

                await registerPushToken(user.id, expoToken);
            } catch {
                // Notifications are optional. Never log the token or response.
            }
        };

        setupNotificationsAfterLogin().catch(() => {});

        return () => {
            isMounted = false;
        };
    }, [user?.id]);
};
