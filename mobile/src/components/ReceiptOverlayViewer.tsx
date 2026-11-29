import React, { useMemo, useState } from 'react';
import {
  Image,
  LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { OcrBlockNode, OcrLineNode } from '../types/ocr';

interface Props {
  imageUri: string;
  imageWidth: number;
  imageHeight: number;
  blocks: OcrBlockNode[];
  showBoxes: boolean;
  onSelectLine?: (line: OcrLineNode) => void;
  height?: number;
}

export const ReceiptOverlayViewer: React.FC<Props> = ({
  imageUri,
  imageWidth,
  imageHeight,
  blocks,
  showBoxes,
  onSelectLine,
  height = 290,
}) => {
  const [containerSize, setContainerSize] = useState({ width: 0, height });
  const [onlySuspects, setOnlySuspects] = useState(false);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height: h } = e.nativeEvent.layout;
    setContainerSize({ width, height: h });
  };

  // Compute letterboxed image render rect matching resizeMode="contain"
  const renderRect = useMemo(() => {
    const cw = containerSize.width;
    const ch = containerSize.height;
    if (!cw || !ch || !imageWidth || !imageHeight) {
      return null;
    }
    const scale = Math.min(cw / imageWidth, ch / imageHeight);
    const drawW = imageWidth * scale;
    const drawH = imageHeight * scale;
    const offsetX = (cw - drawW) / 2;
    const offsetY = (ch - drawH) / 2;
    return { scale, drawW, drawH, offsetX, offsetY };
  }, [containerSize, imageWidth, imageHeight]);

  const lines = useMemo(() => {
    const all: OcrLineNode[] = [];
    for (const block of blocks) {
      for (const line of block.lines || []) {
        if (!onlySuspects || line.isLowConfidenceSuspect) {
          all.push(line);
        }
      }
    }
    return all;
  }, [blocks, onlySuspects]);

  return (
    <View style={styles.wrapper}>
      <View style={[styles.canvas, { height }]} onLayout={onLayout}>
        <Image
          source={{ uri: imageUri }}
          style={StyleSheet.absoluteFill}
          resizeMode="contain"
        />

        {showBoxes && renderRect
          ? lines.map((line, idx) => {
              if (!line.frame) return null;
              const left = renderRect.offsetX + line.frame.left * renderRect.scale;
              const top = renderRect.offsetY + line.frame.top * renderRect.scale;
              const width = Math.max(4, line.frame.width * renderRect.scale);
              const boxH = Math.max(4, line.frame.height * renderRect.scale);
              const suspect = line.isLowConfidenceSuspect;

              return (
                <Pressable
                  key={`line_${idx}_${line.text.slice(0, 8)}`}
                  onPress={() => onSelectLine?.(line)}
                  style={[
                    styles.bbox,
                    {
                      left,
                      top,
                      width,
                      height: boxH,
                      borderColor: suspect ? '#dc2626' : '#0284c7',
                      backgroundColor: suspect
                        ? 'rgba(220, 38, 38, 0.16)'
                        : 'rgba(2, 132, 199, 0.08)',
                    },
                  ]}
                />
              );
            })
          : null}
      </View>

      {showBoxes && blocks.length > 0 ? (
        <View style={styles.legendRow}>
          <Text style={styles.legendText}>
            青枠: 認識行 / 赤枠: 信頼度低・要確認候補
          </Text>
          <Pressable
            onPress={() => setOnlySuspects((v) => !v)}
            style={styles.filterBtn}
          >
            <Text style={styles.filterBtnText}>
              {onlySuspects ? '全行を表示' : '要確認のみ表示'}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: '#0f172a',
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  canvas: {
    width: '100%',
    position: 'relative',
    backgroundColor: '#0f172a',
  },
  bbox: {
    position: 'absolute',
    borderWidth: 1.5,
    borderRadius: 2,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#f8fafc',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  legendText: { fontSize: 11, color: '#475569' },
  filterBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#e2e8f0',
  },
  filterBtnText: { fontSize: 11, fontWeight: '700', color: '#1e293b' },
});
