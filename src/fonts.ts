/**
 * Tripley's type: Space Grotesk for words and JetBrains Mono for numbers,
 * times and codes. Each family is loaded with its weights under one name, so
 * `fontWeight` picks the face on iOS, Android 10+ and the web (older Android
 * shows the regular face). Only the weights used are bundled.
 */
import type { FontFamilyDefinition } from 'expo-font';

export const FONT = { sans: 'SpaceGrotesk', mono: 'JetBrainsMono' } as const;

export const FONT_FAMILIES: FontFamilyDefinition[] = [
  {
    fontFamily: FONT.sans,
    fontDefinitions: [
      { path: require('@expo-google-fonts/space-grotesk/400Regular/SpaceGrotesk_400Regular.ttf'), weight: 400 },
      { path: require('@expo-google-fonts/space-grotesk/500Medium/SpaceGrotesk_500Medium.ttf'), weight: 500 },
      { path: require('@expo-google-fonts/space-grotesk/600SemiBold/SpaceGrotesk_600SemiBold.ttf'), weight: 600 },
      { path: require('@expo-google-fonts/space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf'), weight: 700 },
    ],
  },
  {
    fontFamily: FONT.mono,
    fontDefinitions: [
      { path: require('@expo-google-fonts/jetbrains-mono/400Regular/JetBrainsMono_400Regular.ttf'), weight: 400 },
      { path: require('@expo-google-fonts/jetbrains-mono/600SemiBold/JetBrainsMono_600SemiBold.ttf'), weight: 600 },
    ],
  },
];
