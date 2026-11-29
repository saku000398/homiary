import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { BatchSourceInput } from '../types/ocr';

interface Props {
  visible: boolean;
  onClose: () => void;
  onCaptured: (inputs: BatchSourceInput[]) => void;
}

export const ReceiptCameraModal: React.FC<Props> = ({
  visible,
  onClose,
  onCaptured,
}) => {
  const cameraRef = useRef<CameraView | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraReady, setCameraReady] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const supportsDocScanner = CameraView.isDocumentScannerAvailable;

  const handleTakePhoto = async () => {
    if (!cameraRef.current || !cameraReady || capturing) return;
    setCapturing(true);
    setErrorText(null);
    try {
      const pic = await cameraRef.current.takePictureAsync({
        quality: 1,
        exif: true,
        skipProcessing: false,
      });
      const fileId = `cam_${Date.now()}`;
      onCaptured([
        {
          fileId,
          fileName: `receipt_${fileId}.jpg`,
          mimeType: 'image/jpeg',
          uri: pic.uri,
          width: pic.width,
          height: pic.height,
          sourceType: 'camera',
        },
      ]);
      onClose();
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '撮影に失敗しました');
    } finally {
      setCapturing(false);
    }
  };

  const handleDocumentScanner = async () => {
    if (capturing) return;
    setCapturing(true);
    setErrorText(null);
    try {
      const res = await CameraView.scanDocumentAsync({
        requestPdf: false,
      });
      if (!res || !res.pages?.length) {
        setCapturing(false);
        return;
      }
      const now = Date.now();
      const inputs: BatchSourceInput[] = res.pages.map((uri, idx) => ({
        fileId: `docscan_${now}_${idx}`,
        fileName: `scanned_receipt_${idx + 1}.jpg`,
        mimeType: 'image/jpeg',
        uri,
        sourceType: 'camera',
      }));
      onCaptured(inputs);
      onClose();
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : 'OSドキュメントスキャナーを利用できませんでした',
      );
    } finally {
      setCapturing(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        <View style={styles.topBar}>
          <Pressable onPress={onClose} style={styles.topBtn}>
            <Text style={styles.topBtnText}>閉じる</Text>
          </Pressable>
          <Text style={styles.title}>レシート撮影ガイド</Text>
          <Pressable
            onPress={() => setTorchEnabled((prev) => !prev)}
            style={[styles.topBtn, torchEnabled && styles.topBtnActive]}
          >
            <Text style={styles.topBtnText}>
              {torchEnabled ? 'ライト ON' : 'ライト OFF'}
            </Text>
          </Pressable>
        </View>

        {!permission ? (
          <View style={styles.centerBox}>
            <ActivityIndicator color="#fff" />
          </View>
        ) : !permission.granted ? (
          <View style={styles.centerBox}>
            <Text style={styles.permText}>
              レシートを撮影して端末内でOCRするにはカメラ権限が必要です。
            </Text>
            <Pressable onPress={requestPermission} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>カメラを許可する</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.cameraWrap}>
            <CameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing="back"
              enableTorch={torchEnabled}
              onCameraReady={() => setCameraReady(true)}
            />

            {/* Receipt framing & tilt alignment guide */}
            <View pointerEvents="none" style={styles.overlayWrap}>
              <View style={styles.guidanceBanner}>
                <Text style={styles.guidanceTitle}>撮影品質チェック</Text>
                <Text style={styles.guidanceBody}>
                  • 枠内にレシート全体（上端の店名〜下端の合計）を収める{'\n'}
                  • 真上から水平に構える（強い傾き・台形歪みを防止）{'\n'}
                  • 暗い場所では右上のライトON、手ブレ・ピントぼけに注意
                </Text>
              </View>

              <View style={styles.frameGuide}>
                <View style={[styles.corner, styles.tl]} />
                <View style={[styles.corner, styles.tr]} />
                <View style={[styles.corner, styles.bl]} />
                <View style={[styles.corner, styles.br]} />
                <View style={styles.centerLine} />
              </View>
            </View>

            {errorText ? (
              <View style={styles.errorPill}>
                <Text style={styles.errorText}>{errorText}</Text>
              </View>
            ) : null}

            <View style={styles.bottomControls}>
              {supportsDocScanner ? (
                <Pressable
                  onPress={handleDocumentScanner}
                  disabled={capturing}
                  style={styles.scannerBtn}
                >
                  <Text style={styles.scannerBtnText}>
                    自動台形補正スキャナーを使う
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                onPress={handleTakePhoto}
                disabled={!cameraReady || capturing}
                style={({ pressed }) => [
                  styles.shutterBtn,
                  (!cameraReady || capturing) && styles.disabledBtn,
                  pressed && styles.pressedBtn,
                ]}
              >
                {capturing ? (
                  <ActivityIndicator color="#0f172a" />
                ) : (
                  <Text style={styles.shutterText}>高解像度で撮影</Text>
                )}
              </Pressable>
            </View>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#020617' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#0f172a',
  },
  topBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#1e293b',
  },
  topBtnActive: {
    backgroundColor: '#d97706',
  },
  topBtnText: { color: '#f8fafc', fontSize: 13, fontWeight: '600' },
  title: { color: '#f8fafc', fontSize: 15, fontWeight: '700' },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  permText: {
    color: '#e2e8f0',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 20,
  },
  primaryBtn: {
    backgroundColor: '#0ea5e9',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 10,
  },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  cameraWrap: { flex: 1, position: 'relative' },
  overlayWrap: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 130,
  },
  guidanceBanner: {
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.35)',
  },
  guidanceTitle: {
    color: '#38bdf8',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
  },
  guidanceBody: { color: '#f1f5f9', fontSize: 11.5, lineHeight: 17 },
  frameGuide: {
    flex: 1,
    marginVertical: 14,
    marginHorizontal: 10,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  corner: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderColor: '#38bdf8',
  },
  tl: { top: -1, left: -1, borderTopWidth: 3, borderLeftWidth: 3 },
  tr: { top: -1, right: -1, borderTopWidth: 3, borderRightWidth: 3 },
  bl: { bottom: -1, left: -1, borderBottomWidth: 3, borderLeftWidth: 3 },
  br: { bottom: -1, right: -1, borderBottomWidth: 3, borderRightWidth: 3 },
  centerLine: {
    width: '86%',
    height: 1,
    backgroundColor: 'rgba(56, 189, 248, 0.35)',
  },
  errorPill: {
    position: 'absolute',
    bottom: 128,
    left: 20,
    right: 20,
    backgroundColor: 'rgba(185, 28, 28, 0.9)',
    padding: 10,
    borderRadius: 8,
  },
  errorText: { color: '#fff', fontSize: 12, textAlign: 'center' },
  bottomControls: {
    position: 'absolute',
    bottom: 20,
    left: 16,
    right: 16,
    gap: 10,
    alignItems: 'center',
  },
  scannerBtn: {
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderWidth: 1,
    borderColor: '#38bdf8',
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  scannerBtnText: { color: '#38bdf8', fontSize: 12.5, fontWeight: '700' },
  shutterBtn: {
    width: '100%',
    backgroundColor: '#f8fafc',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  shutterText: { color: '#0f172a', fontSize: 15, fontWeight: '800' },
  disabledBtn: { opacity: 0.5 },
  pressedBtn: { opacity: 0.85 },
});
