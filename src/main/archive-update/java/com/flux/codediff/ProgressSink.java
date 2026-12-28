package com.flux.codediff;

@FunctionalInterface
interface ProgressSink {
    void send(String message);
}
