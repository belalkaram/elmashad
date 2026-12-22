// Prints a new VAPID key pair for Web Push (npm run push-keys). Add the three lines to the Vercel project's
// environment variables once. Changing them later disconnects every registered device until it opens the app again.
import webpush from 'web-push';

const { publicKey, privateKey } = webpush.generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
console.log('VAPID_SUBJECT=https://<your-domain>');
