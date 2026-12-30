import { Alert, Linking } from 'react-native';

const email = 'support@lazarflow.app';
// Anything configured here is public in the distributed app.
const businessNumber = process.env.EXPO_PUBLIC_SUPPORT_WHATSAPP;

export async function contactSupport(subject: string) {
  const topic = encodeURIComponent(subject);
  const url = businessNumber && /^[1-9]\d{7,14}$/.test(businessNumber)
    ? `https://wa.me/${businessNumber}?text=${topic}`
    : `mailto:${email}?subject=${topic}`;
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert('Contact support', `Email us at ${email}.`);
  }
}

// Public business contact. Only include the selected topic in the draft.
export const designWhatsApp = '+91 9121314837';
const messages = {
  design: 'Hi LazarFlow! I would like to request a custom design.',
  collaboration: 'Hi LazarFlow! I would like to discuss a collaboration.',
};

export async function contactBusiness(topic: keyof typeof messages) {
  const phone = designWhatsApp.replace(/\D/g, '');
  try {
    await Linking.openURL(`https://wa.me/${phone}?text=${encodeURIComponent(messages[topic])}`);
  } catch {
    Alert.alert('WhatsApp', `${designWhatsApp}\n${email}`);
  }
}
