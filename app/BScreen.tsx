import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, Linking, StyleSheet, View } from 'react-native';
import { Adjust, AdjustEvent } from 'react-native-adjust';
import WebView from 'react-native-webview';
import * as Progress from 'react-native-progress';
import * as TrackingTransparency from 'expo-tracking-transparency';
import DeviceInfo from 'react-native-device-info';

export default function BScreen({ data }: { data: any }) {
    const wvRef = useRef<WebView>(null);
    const [loading, setLoading] = useState<boolean>(true);

    useEffect(() => {
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            if (wvRef.current) {
                wvRef.current.goBack();
                return true;
            }
            return false;
        });
        return () => subscription.remove();
    }, []);

    function callH5Callback(callback: string, result: string) {
        const safe = (result ?? '').replace(/'/g, "\\'");
        wvRef.current?.injectJavaScript(`${callback}('${safe}')`);
    }

    return (
        // eslint-disable-next-line react/self-closing-comp
        <View style={{ flex: 1 }}>
            <WebView
                style={{ flex: 1 }}
                ref={wvRef}
                source={{ uri: data.toUrl }}
                injectedJavaScript={data.config}
                injectedJavaScriptBeforeContentLoaded={data.config}
                onLoadEnd={() => {
                    wvRef.current?.injectJavaScript(data.config);
                    setLoading(false);
                }}
                javaScriptCanOpenWindowsAutomatically={true}
                setSupportMultipleWindows={true}
                onOpenWindow={async event => {
                    await Linking.openURL(event.nativeEvent.targetUrl);
                }}
                onShouldStartLoadWithRequest={request => {
                    if (request.url.includes('.apk')) {
                        Linking.openURL(request.url);
                        return false;
                    } else if (request.url.includes('intent://')) {
                        const withoutScheme = request.url.replace('intent://', '');
                        const hashIndex = withoutScheme.indexOf('#Intent');
                        const path = withoutScheme.substring(0, hashIndex);
                        const intentPart = withoutScheme.substring(hashIndex);
                        const schemeMatch = intentPart.match(/scheme=([^;]+)/);
                        const scheme = schemeMatch ? schemeMatch[1] : 'https';
                        const realUrl = `${scheme}://${path}`;

                        console.log(realUrl);
                        Linking.openURL('googlechrome://navigate?url=' + realUrl);
                        return false;
                    }
                    return true;
                }}
                onMessage={async event => {
                    const d = JSON.parse(event.nativeEvent.data);
                    console.log(d)
                    const e = d['event'];
                    if (e == 'openWindow') {
                        await Linking.openURL(d['params']['url']);
                    } else {
                        var adjustEvent = new AdjustEvent(e);
                        if (d['params']['revenue']) {
                            adjustEvent.setRevenue(
                                Number(d['params']['revenue']),
                                d['params']['currency'],
                            );
                        }
                        Adjust.trackEvent(adjustEvent);
                    }
                }}
            />

            {loading && (
                <View style={StyleSheet.absoluteFill}>
                    <View style={styles.overlay}>
                        <View style={styles.loadingContainer}>
                            <Image source={require('../assets/icon.png')} style={{ width: 100, height: 100 }} />
                            <View style={{ height: 10 }} />
                            <Progress.Bar
                                indeterminate={true}
                                width={120}
                                height={1}
                                color="#ffffff"
                            />
                        </View>
                    </View>
                </View>
            )}
        </View>
    );
}
//这里是样式
const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: 'rgba(0, 0, 0, 1)',
    },
    loadingContainer: {
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
        borderRadius: 10,
    },
});