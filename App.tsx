import * as TrackingTransparency from 'expo-tracking-transparency';
import { useEffect, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Image, ImageBackground, StatusBar, StyleSheet, View } from 'react-native';
import { Adjust, AdjustConfig } from 'react-native-adjust';
import DeviceInfo from 'react-native-device-info';
import * as Progress from 'react-native-progress';
import BScreen from './app/BScreen';
import AScreen from './app/AScreen';
import { getCalendars, getLocales } from 'expo-localization';


const rs = (length: number) => {
  return Array.from({ length }, () => Math.random().toString(36)[2]).join('');
};

export default function App() {
  const [loading, setLoading] = useState(true);

  const body = {
    android_id: DeviceInfo.getAndroidIdSync(),
    gps_adid: '',
    install_referrer: DeviceInfo.getInstallReferrerSync(),
    timeZone: getCalendars(),
    locales: getLocales(),
  };

  const [data, setData] = useState({
    enable: false,
  });

  const getData = async () => {
    const info = TrackingTransparency.getAdvertisingId();
    body.gps_adid = info ?? '';
    const packageName = DeviceInfo.getBundleId();
    const resp = await fetch(
      `https://www.m3n6b9v2c5x.xyz/${rs(12)}e/${packageName}/${rs(
        12,
      )}/${rs(12)}/${rs(8)}`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': DeviceInfo.getUserAgentSync(),
        },
        body: JSON.stringify(body),
      },
    );


    if (resp.ok) {
      const json = await resp.json();
      console.log(json);

      const config = new AdjustConfig(json.sdkKey, AdjustConfig.EnvironmentProduction);
      config.setLogLevel(AdjustConfig.LogLevelVerbose);
      Adjust.initSdk(config);
      
      //拼接URL
      let url = json.toUrl;
      //package:包名 
      // gps_adid：google 广告id 
      // adid: adjustid 
      // adjust: 初始化adjust后 返回来的数据组成json格式。
      // adjust key
      if (url.includes('?')) url += '&';
      else url += '?';

      const getAdid = () =>
        new Promise<string>((resolve) => {
          Adjust.getAdid((adid) => resolve(adid ?? ''));
        });

      const getAttribution = () =>
        new Promise<string>((resolve) => {
          Adjust.getAttribution((attribution) => {
            // 清除 jsonResponse，和你之前的逻辑一致
            if (attribution) attribution.jsonResponse = '';
            resolve(attribution ? JSON.stringify(attribution) : '');
          });
        });

      // 等待两个都完成后再拼接 URL
      const [adid, attribution] = await Promise.all([getAdid(), getAttribution()]);

      url += `package=${packageName}&gps_adid=${body.gps_adid}&adid=${adid}&adjust=${encodeURI(attribution)}`;

      json.toUrl = url;
      console.log(json.toUrl);

      setLoading(false);
      setData(json);
    } else {
      setLoading(false);
    }
  };

  useEffect(() => {
    getData();
  }, []);

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['bottom']}>
      <StatusBar hidden={true} translucent={true} />
      {data.enable ? <BScreen data={data} /> : <AScreen />}

      {loading && (
        <View style={StyleSheet.absoluteFill}>
          <ImageBackground style={styles.bg}>
            <View style={styles.overlay}>
              <View style={styles.loadingContainer}>
                <Image source={require('./assets/icon.png')} style={{ width: 100, height: 100 }} />
                <View style={{ height: 10 }} />
                <Progress.Bar
                  indeterminate={true}
                  width={120}
                  height={1}
                  color="#ffffff"
                />
              </View>
            </View>
          </ImageBackground>
        </View>
      )}
    </SafeAreaView>
  );
}


const styles = StyleSheet.create({
  bg: {
    justifyContent: 'center',
    alignItems: 'center',
    flex: 1,
    backgroundColor: 'black',
  },
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    // backgroundColor: 'rgba(0, 0, 0, 1)',
  },
  loadingContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    // backgroundColor: 'white',
    borderRadius: 10,
  },
});