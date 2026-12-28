"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export const postcodeScriptSrc =
  "//t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";

export type KakaoPostcodeData = {
  zonecode: string;
  roadAddress: string;
  jibunAddress: string;
};

export function selectedAddressFields(data: KakaoPostcodeData) {
  const roadAddress = data.roadAddress.trim();
  return {
    postalCode: data.zonecode.trim(),
    addressLine1: roadAddress || data.jibunAddress.trim(),
  };
}

type KakaoPostcodeInstance = {
  embed: (element: HTMLElement) => void;
};

type KakaoPostcodeConstructor = new (options: {
  oncomplete: (data: KakaoPostcodeData) => void;
  onresize?: (size: { height: number }) => void;
  width?: string;
  height?: string;
}) => KakaoPostcodeInstance;

declare global {
  interface Window {
    kakao?: {
      Postcode?: KakaoPostcodeConstructor;
    };
  }
}

let scriptPromise: Promise<void> | null = null;

function loadPostcodeScript() {
  if (window.kakao?.Postcode) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = postcodeScriptSrc;
    script.async = true;
    script.onload = () => {
      if (window.kakao?.Postcode) {
        resolve();
        return;
      }
      scriptPromise = null;
      reject(new Error("postcode"));
    };
    script.onerror = () => {
      scriptPromise = null;
      script.remove();
      reject(new Error("postcode"));
    };
    document.head.append(script);
  });
  return scriptPromise;
}

export function AddressSearch({
  onSelect,
}: {
  onSelect: (fields: { postalCode: string; addressLine1: string }) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelect);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  async function openSearch() {
    setFailed(false);
    setLoading(true);
    try {
      await loadPostcodeScript();
      setOpen(true);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    const wrap = wrapRef.current;
    const Postcode = window.kakao?.Postcode;
    if (!wrap || !Postcode) return;
    wrap.replaceChildren();
    new Postcode({
      oncomplete(data) {
        onSelectRef.current(selectedAddressFields(data));
        setOpen(false);
      },
      onresize(size) {
        wrap.style.height = `${size.height}px`;
      },
      width: "100%",
      height: "100%",
    }).embed(wrap);
  }, [open]);

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="secondary"
        disabled={loading}
        onClick={() => void openSearch()}
      >
        주소 찾기
      </Button>
      {failed ? (
        <p role="alert" className="text-caption text-error">
          주소 찾기를 불러오지 못했어요. 주소를 직접 입력해 주세요.
        </p>
      ) : null}
      {open ? (
        <div className="space-y-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setOpen(false)}
          >
            닫기
          </Button>
          <div
            ref={wrapRef}
            className="h-[400px] w-full min-w-0 overflow-hidden rounded-input border border-border"
          />
        </div>
      ) : null}
    </div>
  );
}
