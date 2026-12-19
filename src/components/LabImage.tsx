import React, { useEffect, useState } from 'react';
import {
  Image,
  ImageProps,
  ImageSourcePropType,
  Platform,
  View,
} from 'react-native';

import {
  getCachedWebPhotoUrl,
  isWebIdbPhotoUri,
  resolveWebPhotoUrl,
} from '../services/webPhotoStore';

function extractUri(source: ImageSourcePropType | undefined): string | null {
  if (!source || typeof source === 'number' || Array.isArray(source)) {
    return null;
  }
  if (typeof source === 'object' && 'uri' in source && typeof source.uri === 'string') {
    return source.uri;
  }
  return null;
}

/**
 * 跨平台实验图片组件：
 * - Android / iOS 原生端零开销直接透传给 React Native <Image>；
 * - Web 端自动将 IndexedDB 照片引用（idb://labnotes-photos/...）解析为内存 ObjectURL 渲染。
 */
export function LabImage({ source, style, ...rest }: ImageProps) {
  const uri = Platform.OS === 'web' ? extractUri(source) : null;
  const needsIdb = Boolean(uri && isWebIdbPhotoUri(uri));

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() => {
    if (!needsIdb || !uri) return null;
    return getCachedWebPhotoUrl(uri);
  });

  useEffect(() => {
    if (!needsIdb || !uri) {
      setResolvedUrl(null);
      return;
    }

    const cached = getCachedWebPhotoUrl(uri);
    if (cached) {
      setResolvedUrl(cached);
      return;
    }

    let active = true;
    void resolveWebPhotoUrl(uri).then((url) => {
      if (active) {
        setResolvedUrl(url);
      }
    });

    return () => {
      active = false;
    };
  }, [needsIdb, uri]);

  if (!needsIdb) {
    return <Image source={source} style={style} {...rest} />;
  }

  if (!resolvedUrl) {
    return (
      <View
        style={[
          { backgroundColor: '#162428' },
          style as ImageProps['style'],
        ]}
      />
    );
  }

  return <Image source={{ uri: resolvedUrl }} style={style} {...rest} />;
}
