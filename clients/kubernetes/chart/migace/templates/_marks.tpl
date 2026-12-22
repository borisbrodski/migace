{{/*
The marks of a pod that uses the schema. The phase finish of an upgrade asks the cluster for every pod with the label
of the setup, and goes on only when each carries the fingerprint of the new migration script.

In the pod template of every workload that uses the schema:

  metadata:
    labels:
      {{- include "migace.podLabels" . | nindent 6 }}
    annotations:
      {{- include "migace.podAnnotations" . | nindent 6 }}
  spec:
    containers:
      - env:
          {{- include "migace.env" . | nindent 10 }}
*/}}

{{/* The label that says which setup the pod belongs to: the "name" of migace.yaml. */}}
{{- define "migace.podLabels" -}}
migace.openbrod.org/setup: {{ required "migace.setup is the name of the setup: the \"name\" of migace.yaml" .Values.migace.setup | quote }}
{{- end }}

{{/* The annotation with the fingerprint of the migration script that the image holds. A label is too short for it. */}}
{{- define "migace.podAnnotations" -}}
migace.openbrod.org/fingerprint: {{ required "migace.fingerprint is the fingerprint of the migration script of the image: the \"fingerprint\" of its JSON file" .Values.migace.fingerprint | quote }}
{{- end }}

{{/*
The two variables through which the pod hands its own marks to the application. The start check of the application
compares them with its build, so a pod with wrong marks does not start. The downward API needs no right.
*/}}
{{- define "migace.env" -}}
- name: MIGACE_SETUP
  valueFrom:
    fieldRef:
      fieldPath: metadata.labels['migace.openbrod.org/setup']
- name: MIGACE_FINGERPRINT
  valueFrom:
    fieldRef:
      fieldPath: metadata.annotations['migace.openbrod.org/fingerprint']
{{- end }}
