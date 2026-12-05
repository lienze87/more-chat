import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Platform, StyleSheet, View} from 'react-native';
import WebViewBase, {type WebViewProps} from 'react-native-webview';
import {PREVIEW_LIMITS} from '../../../config/appConfig';
import {parseChromiumMajor} from '../../../features/files/webviewVersion';
import {openExternalUrl} from '../../../adapters/platform/linking';
import {EmptyState} from '../../primitives/EmptyState';
import {useTheme} from '../../theme/ThemeProvider';
import type {HtmlPreviewProps} from './HtmlPreview.types';

type Capability =
  | {status: 'checking'}
  | {
      status: 'ready';
      supported: boolean;
      version: number | null;
      reason?: 'version' | 'timeout' | 'probe-error';
    };

// WebView 的默认泛型参数是 undefined，直接当 JSX 组件用会把 props 收窄成 never。
const Viewer = WebViewBase as unknown as React.ComponentType<WebViewProps>;

let cachedCapability: Capability | undefined;

function initialCapability(): Capability {
  if (Platform.OS !== 'android') {
    return {status: 'ready', supported: true, version: null};
  }
  return cachedCapability ?? {status: 'checking'};
}

function capabilityFromUserAgent(userAgent: string): Capability {
  const version = parseChromiumMajor(userAgent);
  const supported =
    version !== null && version >= PREVIEW_LIMITS.minChromiumMajor;
  return {
    status: 'ready',
    supported,
    version,
    ...(supported ? {} : {reason: 'version' as const}),
  };
}

function HtmlLoading() {
  return (
    <View style={styles.loading}>
      <ActivityIndicator />
    </View>
  );
}

function WebViewProbe({
  onResult,
}: {
  onResult: (capability: Capability) => void;
}) {
  return (
    <Viewer
      source={{
        html: '<!doctype html><html><body></body></html>',
      }}
      injectedJavaScript="window.ReactNativeWebView.postMessage(navigator.userAgent)"
      onMessage={event =>
        onResult(capabilityFromUserAgent(event.nativeEvent.data))
      }
      onError={() =>
        onResult({
          status: 'ready',
          supported: false,
          version: null,
          reason: 'probe-error',
        })
      }
      originWhitelist={['*']}
      javaScriptEnabled
      cacheEnabled={false}
      setSupportMultipleWindows={false}
      style={styles.probe}
    />
  );
}

export function HtmlPreview({
  content,
  onShowSource,
  reloadToken = 0,
}: HtmlPreviewProps) {
  const {colors} = useTheme();
  const [capability, setCapability] = useState<Capability>(initialCapability);
  const [error, setError] = useState<string>();
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (capability.status !== 'checking') {
      return;
    }
    const timer = setTimeout(() => {
      // 超时可能是冷启动或瞬时错误，不写入缓存，下次打开时重新探测。
      setCapability({
        status: 'ready',
        supported: false,
        version: null,
        reason: 'timeout',
      });
    }, PREVIEW_LIMITS.webViewProbeTimeoutMs);
    return () => clearTimeout(timer);
  }, [capability.status]);

  useEffect(() => {
    // 只缓存成功结果；失败可能是一次性的，避免整个会话都被降级为源码。
    if (capability.status === 'ready' && capability.supported) {
      cachedCapability = capability;
    }
  }, [capability]);

  const detectAgain = () => {
    cachedCapability = undefined;
    setCapability({status: 'checking'});
  };

  if (capability.status === 'checking') {
    return (
      <View style={styles.flex}>
        <WebViewProbe onResult={setCapability} />
        <View style={styles.loading}>
          <ActivityIndicator color={colors.accent} />
        </View>
      </View>
    );
  }

  if (!capability.supported) {
    return (
      <EmptyState
        title="无法预览 HTML"
        description={
          capability.version === null
            ? `无法确认系统 WebView 版本，需要 Chromium ${PREVIEW_LIMITS.minChromiumMajor} 或更高。请更新 Android System WebView 后重试。`
            : `当前系统 WebView 为 Chromium ${capability.version}，需要 ${PREVIEW_LIMITS.minChromiumMajor} 或更高。请更新 Android System WebView 后重试。`
        }
        action={
          capability.reason === 'version'
            ? {label: '查看源码', onPress: onShowSource}
            : {label: '重新检测', onPress: detectAgain}
        }
      />
    );
  }

  if (error) {
    return (
      <EmptyState
        title="无法显示 HTML"
        description={error}
        action={{
          label: '重试',
          onPress: () => {
            setError(undefined);
            setRetry(value => value + 1);
          },
        }}
      />
    );
  }

  return (
    <Viewer
      key={`${reloadToken}-${retry}`}
      source={{html: content, baseUrl: PREVIEW_LIMITS.htmlBaseUrl}}
      originWhitelist={['*']}
      javaScriptEnabled
      domStorageEnabled
      incognito
      cacheEnabled={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      setSupportMultipleWindows={false}
      javaScriptCanOpenWindowsAutomatically={false}
      mixedContentMode="never"
      thirdPartyCookiesEnabled={false}
      sharedCookiesEnabled={false}
      forceDarkOn={false}
      textZoom={100}
      mediaPlaybackRequiresUserAction
      allowsInlineMediaPlayback
      allowsBackForwardNavigationGestures={false}
      startInLoadingState
      renderLoading={HtmlLoading}
      onError={event =>
        setError(event.nativeEvent.description || '页面加载失败，请重试。')
      }
      onRenderProcessGone={event =>
        setError(
          event.nativeEvent.didCrash
            ? '预览进程崩溃，请重试。'
            : '预览进程被系统回收，请重试。',
        )
      }
      onContentProcessDidTerminate={() =>
        setError('预览进程被系统回收，请重试。')
      }
      onOpenWindow={event => {
        const url = event.nativeEvent.targetUrl;
        if (/^(?:https?:|mailto:|tel:)/i.test(url)) {
          openExternalUrl(url);
        }
      }}
      onShouldStartLoadWithRequest={request => {
        const {url, isTopFrame} = request;
        if (
          url === PREVIEW_LIMITS.htmlBaseUrl ||
          url === PREVIEW_LIMITS.htmlBaseUrl.slice(0, -1) ||
          url.startsWith(`${PREVIEW_LIMITS.htmlBaseUrl}#`) ||
          url === 'about:blank' ||
          url.startsWith('about:blank#') ||
          url.startsWith('data:text/html')
        ) {
          return true;
        }
        if (!isTopFrame) {
          return false;
        }
        if (/^(?:https?:|mailto:|tel:)/i.test(url)) {
          openExternalUrl(url);
        }
        return false;
      }}
      containerStyle={[
        styles.flex,
        {backgroundColor: colors.htmlPreviewCanvas},
      ]}
      style={[styles.flex, {backgroundColor: colors.htmlPreviewCanvas}]}
    />
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  probe: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
  },
});
