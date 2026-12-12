import {CryptoDigestAlgorithm, digestStringAsync} from 'expo-crypto';

export const documentHash = (text: string) =>
  digestStringAsync(CryptoDigestAlgorithm.SHA256, text);
