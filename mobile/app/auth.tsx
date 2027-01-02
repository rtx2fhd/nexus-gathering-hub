import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Btn, Field, FONT, LinkBtn, NexusMark, Notice, StudioMark, T } from "@/components/nexus/ui";
import { readable } from "@/lib/layout";
import { arError, cleanUsername, isValidUsername } from "@/lib/nexus/rules";
import { supabase, WEBSITE_URL } from "@/lib/nexus/supabase";

type Mode = "login" | "signup" | "forgot";

// Signed-out people see only this screen; a session swaps it for the tabs (see the guards in _layout.tsx).
export default function AuthScreen() {
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [available, setAvailable] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [canResend, setCanResend] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setAvailable(null);
    if (mode !== "signup" || !isValidUsername(username)) return;
    const timer = setTimeout(async () => {
      const { data } = await supabase.rpc("username_available", { _username: username });
      setAvailable(data ?? null);
    }, 350);
    return () => clearTimeout(timer);
  }, [username, mode]);

  function go(next: Mode) {
    setMode(next);
    setError("");
    setNotice("");
    setCanResend(false);
  }

  async function submit() {
    const mail = email.trim();
    setError("");
    setNotice("");
    setCanResend(false);
    if (!mail) return setError("اكتب بريدك الإلكتروني.");
    if (mode !== "forgot" && password.length < 6) return setError("كلمة المرور 6 أحرف على الأقل.");
    setBusy(true);
    try {
      if (mode === "forgot") {
        const { error: err } = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: `${WEBSITE_URL}/reset-password` });
        if (err) throw err;
        setNotice("أرسلنا رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني.");
      } else if (mode === "signup") {
        if (!isValidUsername(username)) return setError("اسم المستخدم: 3 إلى 24 حرفًا إنجليزيًا صغيرًا أو رقمًا أو _.");
        const { data: free } = await supabase.rpc("username_available", { _username: username });
        if (free === false) return setError("اسم المستخدم محجوز. اختر اسمًا آخر.");
        const { data, error: err } = await supabase.auth.signUp({
          email: mail,
          password,
          options: { emailRedirectTo: `${WEBSITE_URL}/app`, data: { display_name: displayName.trim() || username, username } },
        });
        if (err) throw err;
        if (data.session) return;
        if (data.user?.identities && data.user.identities.length === 0) {
          setError("هذا البريد مسجّل مسبقًا. سجّل الدخول بدلًا من ذلك.");
        } else {
          setNotice("أرسلنا رابط التحقق إلى بريدك الإلكتروني. افتح الرسالة لتفعيل الحساب ثم سجّل الدخول.");
          setCanResend(true);
          setMode("login");
        }
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (err) {
          if (err.message.toLowerCase().includes("not confirmed")) setCanResend(true);
          throw err;
        }
      }
    } catch (err) {
      setError(arError(err));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    const { error: err } = await supabase.auth.resend({ type: "signup", email: email.trim(), options: { emailRedirectTo: `${WEBSITE_URL}/app` } });
    if (err) setError(arError(err));
    else setNotice("أعدنا إرسال رسالة التحقق. تفقّد بريدك.");
  }

  const title = mode === "login" ? "مرحباً بعودتك" : mode === "signup" ? "أنشئ مساحتك" : "استعادة كلمة المرور";
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        className="flex-1 bg-background"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[readable, { flexGrow: 1, justifyContent: "center", paddingTop: insets.top + 32, paddingBottom: insets.bottom + 32 }]}
      >
        <View className="gap-inset px-margin">
          <View className="items-center gap-stack pb-inset">
            <NexusMark size={64} />
            <Text style={{ fontFamily: FONT.display, fontSize: 30, lineHeight: 38, letterSpacing: 5 }} className="text-foreground">
              NEXUS
            </Text>
            <T weight="bold" center accessibilityRole="header" className="pt-stack text-[22px] leading-[34px]">
              {title}
            </T>
            <T center className="text-muted-foreground">
              {mode === "forgot" ? "اكتب بريدك وسنرسل لك رابط الاستعادة" : "ادخل إلى مجتمعك وابدأ التواصل"}
            </T>
          </View>

          {mode === "signup" ? (
            <>
              <Field label="اسم العرض" value={displayName} maxLength={40} onChangeText={setDisplayName} placeholder="اسمك داخل NEXUS" />
              <Field
                label="اسم المستخدم"
                value={username}
                maxLength={24}
                onChangeText={(v) => setUsername(cleanUsername(v))}
                placeholder="username"
                autoCapitalize="none"
                autoCorrect={false}
                hint={
                  username.length > 0 && !isValidUsername(username) ? (
                    <T className="text-[13px] leading-[20px] text-[#ff9db0]">3 أحرف على الأقل: حروف إنجليزية صغيرة وأرقام و _</T>
                  ) : available === true ? (
                    <T className="text-[13px] leading-[20px] text-success">اسم المستخدم متاح</T>
                  ) : available === false ? (
                    <T className="text-[13px] leading-[20px] text-[#ff9db0]">اسم المستخدم محجوز</T>
                  ) : undefined
                }
              />
            </>
          ) : null}
          <Field
            label="البريد الإلكتروني"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {mode !== "forgot" ? (
            <Field
              label="كلمة المرور"
              value={password}
              onChangeText={setPassword}
              placeholder="6 أحرف على الأقل"
              secureTextEntry
              textContentType={mode === "signup" ? "newPassword" : "password"}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              autoCapitalize="none"
              onSubmitEditing={() => void submit()}
            />
          ) : null}

          <Notice text={error} tone="error" />
          <Notice text={notice} tone="ok" />
          {canResend ? <LinkBtn label="إعادة إرسال رسالة التحقق" onPress={() => void resend()} /> : null}

          <Btn
            label={mode === "login" ? "تسجيل الدخول" : mode === "signup" ? "إنشاء الحساب" : "إرسال رابط الاستعادة"}
            busy={busy}
            onPress={() => void submit()}
          />
          <View>
            {mode === "login" ? <LinkBtn label="نسيت كلمة المرور؟" onPress={() => go("forgot")} /> : null}
            <LinkBtn
              label={mode === "login" ? "ما عندك حساب؟ أنشئ حساب" : "عندك حساب؟ سجّل دخولك"}
              onPress={() => go(mode === "login" ? "signup" : "login")}
            />
          </View>
          <View className="pt-inset">
            <StudioMark />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
