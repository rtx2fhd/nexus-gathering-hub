import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

// The file picker is not part of every app shell. When it is missing, the file button says so instead of crashing.
const hasDocumentPicker = Platform.OS === "web" || !!requireOptionalNativeModule("ExpoDocumentPicker");
export const DocumentPicker: typeof import("expo-document-picker") | null = hasDocumentPicker ? require("expo-document-picker") : null;
