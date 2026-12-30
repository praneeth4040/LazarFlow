import { Alert } from 'react-native';
import React from 'react';

export const globalAlertRef = React.createRef();

export const CustomAlert = {
    alert: (title, message, buttons, options) => {
        if (globalAlertRef.current) {
            globalAlertRef.current.alert(title, message, buttons, options);
        } else {
            Alert.alert(title, message, buttons, options);
        }
    }
};